import json
import io
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from datetime import datetime, timedelta, timezone
from pathlib import Path

from apps.engine.src.forecast_evaluation import Experiment, ForecastPayload, Observation
from scripts.forecast_shadow.collectors import normalize_open_meteo
from scripts.forecast_shadow.demo import create_demo
from scripts.forecast_shadow.store import Archive
from scripts.forecast_shadow.__main__ import parser, run

T = datetime(2026, 9, 1, tzinfo=timezone.utc)
CONFIG = dict(siteId="test", capacityKw=8, performanceRatio=.8, latitude=32, longitude=34,
              providers={"open-meteo": "best-match"}, actualSource="solaredge")


class ArchiveTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.path = Path(self.directory.name) / "experiment.sqlite"
        self.archive = Archive(self.path, Experiment(**CONFIG))

    def tearDown(self):
        self.archive.close()
        self.directory.cleanup()

    def payload(self):
        return ForecastPayload(siteId="test", provider="open-meteo", modelVersion="best-match",
                               points=[dict(start=T, ghiWm2=100)])

    def test_forecast_persisted_idempotent_and_append_only(self):
        capture = T-timedelta(hours=1)
        run_id = self.archive.add_forecast(self.payload(), {"raw": 1}, capture)
        self.assertEqual(run_id, self.archive.add_forecast(self.payload(), {"raw": 1}, capture))
        self.assertEqual(len(self.archive.forecasts()), 1)
        with self.assertRaises(sqlite3.IntegrityError):
            self.archive.db.execute("UPDATE forecasts SET raw='{}'")
        with self.assertRaises(sqlite3.IntegrityError):
            self.archive.db.execute("DELETE FROM forecasts")

    def test_config_cannot_change(self):
        with self.assertRaises(ValueError):
            Archive(self.path, Experiment(**{**CONFIG, "performanceRatio": .9}))

    def test_retroactive_capture_cannot_enter_archive(self):
        with self.assertRaises(ValueError):
            self.archive.add_forecast(self.payload(), {}, T+timedelta(seconds=1))
        self.assertEqual(self.archive.forecasts(), [])

    def test_actual_sources_and_kinds_enforced(self):
        item = Observation(timestamp=T, productionWh=100, intervalMinutes=60, source="mock")
        for source, kind in (("mock", "synthetic"), ("solaredge", "measured")):
            with self.assertRaises(ValueError):
                self.archive.add_observations([item], source, kind, T+timedelta(hours=1))

    def test_future_actual_rejected(self):
        item = Observation(timestamp=T, productionWh=100, intervalMinutes=60)
        with self.assertRaises(ValueError):
            self.archive.add_observations([item], "solaredge", "measured", T)

    def test_revision_is_audited_and_changes_fingerprint(self):
        first = Observation(timestamp=T, productionWh=100, intervalMinutes=60)
        second = Observation(timestamp=T, productionWh=200, intervalMinutes=60)
        self.archive.add_observations([first], "solaredge", "measured", T+timedelta(hours=1))
        before = self.archive.fingerprint()
        self.archive.add_observations([second], "solaredge", "measured", T+timedelta(hours=2))
        self.assertNotEqual(before, self.archive.fingerprint())
        self.assertEqual(len(self.archive.observations()), 1)
        self.assertEqual(self.archive.observations()[0].productionWh, 200)
        self.assertEqual(self.archive.db.execute("SELECT COUNT(*) FROM observation_batches").fetchone()[0], 2)

    def test_overlapping_import_is_atomic(self):
        first = Observation(timestamp=T, productionWh=100, intervalMinutes=60)
        second = Observation(timestamp=T+timedelta(minutes=15), productionWh=200, intervalMinutes=15)
        self.archive.add_observations([first], "solaredge", "measured", T+timedelta(hours=1))
        with self.assertRaises(ValueError):
            self.archive.add_observations([second], "solaredge", "measured", T+timedelta(hours=1))
        self.assertEqual(len(self.archive.observations()), 1)

    def test_open_meteo_preceding_hour_and_null_handling(self):
        raw = {"utc_offset_seconds": 0, "hourly_units": {"time": "unixtime", "shortwave_radiation": "W/m²"},
               "hourly": {"time": [(T+timedelta(hours=i)).timestamp() for i in range(4)],
                          "shortwave_radiation": [100, 200, None, 0]}}
        payload = normalize_open_meteo(raw, self.archive.config, T)
        self.assertEqual([(p.start, p.ghiWm2) for p in payload.points], [(T, 200), (T+timedelta(hours=2), 0)])
        raw["hourly_units"]["shortwave_radiation"] = "J/m2"
        with self.assertRaises(ValueError):
            normalize_open_meteo(raw, self.archive.config, T)

    def test_capture_command_archives_normalized_and_raw_forecast(self):
        target = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)+timedelta(hours=2)
        raw = {"utc_offset_seconds": 0, "hourly_units": {"time": "unixtime", "shortwave_radiation": "W/m²"},
               "hourly": {"time": [(target+timedelta(hours=1)).timestamp()], "shortwave_radiation": [400]}}
        args = parser().parse_args(["--store", str(self.path), "capture-open-meteo"])
        with patch("urllib.request.urlopen", return_value=io.BytesIO(json.dumps(raw).encode())) as transport:
            result = run(args)
        self.assertEqual(result["status"], "captured")
        self.assertEqual(self.archive.forecasts()[0].points[0].start, target)
        self.assertEqual(self.archive.forecasts()[0].points[0].ghiWm2, 400)
        self.assertIn("timezone=UTC", transport.call_args.args[0])
        self.assertEqual(json.loads(self.archive.db.execute("SELECT raw FROM forecasts").fetchone()[0]), raw)

    def test_normalized_import_rejects_backdating_field(self):
        source = Path(self.directory.name) / "forecast.json"
        source.write_text(json.dumps({**self.payload().model_dump(mode="json"), "capturedAt": "2026-08-31T00:00:00Z"}))
        args = parser().parse_args(["--store", str(self.path), "import-forecast", "--input", str(source)])
        with self.assertRaises(ValueError):
            run(args)
        self.assertEqual(self.archive.forecasts(), [])

    def test_demo_and_cli_report_roundtrip(self):
        directory = Path(self.directory.name) / "demo"
        demo = json.loads(create_demo(directory).read_text())
        self.assertEqual(demo["dataKind"], "synthetic")
        self.assertEqual(demo["validActualHours"], 47)
        self.assertEqual(demo["bands"][2]["completeUtcDays"], 1)
        output = directory / "cli-report.json"
        command = [sys.executable, "-m", "scripts.forecast_shadow", "--store", str(directory / "synthetic.sqlite"),
                   "report", "--start", "2026-09-01T00:00:00Z", "--end", "2026-09-03T00:00:00Z", "--output", str(output)]
        result = subprocess.run(command, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(output.read_text()), demo)
        rerun = subprocess.run(command, capture_output=True, text=True)
        self.assertNotEqual(rerun.returncode, 0)  # Existing reports are never overwritten.

    def test_cli_accepts_actual_telemetry_envelope_and_source(self):
        source = Path(self.directory.name) / "actuals.json"
        source.write_text(json.dumps({"success": True, "data": [{"timestamp": T.isoformat(),
                          "productionWh": 1000, "intervalMinutes": 60, "source": "solaredge"}]}))
        command = [sys.executable, "-m", "scripts.forecast_shadow", "--store", str(self.path),
                   "import-actuals", "--input", str(source), "--site-id", "test", "--source", "solaredge", "--kind", "measured"]
        result = subprocess.run(command, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.archive.observations()[0].productionWh, 1000)


if __name__ == "__main__":
    unittest.main(verbosity=2)
