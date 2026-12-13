import csv
import hashlib
import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import Mock, patch

from apps.engine.src.ausgrid_normalization import END_LABELS
from apps.engine.src.forecast_evaluation import Experiment
from scripts.forecast_shadow import ausgrid_sample as sample
from scripts.forecast_shadow.ausgrid_hourly import prepare as prepare_hourly
from apps.engine.src.hourly_battery import parse_hours
from scripts.forecast_shadow.__main__ import parser, run
from scripts.forecast_shadow.store import Archive


class AusgridSampleTests(unittest.TestCase):
    def test_download_sends_only_fixed_public_gets(self):
        requests = []

        def response(request, timeout):
            requests.append(request)
            return io.BytesIO(b"public fixture")

        opener = Mock()
        opener.open.side_effect = response
        with tempfile.TemporaryDirectory() as directory, patch("urllib.request.build_opener", return_value=opener):
            result = sample.fetch(Path(directory))
        self.assertEqual(result["downloadedFiles"], 2)
        self.assertEqual([r.full_url for r in requests], list(sample.URLS.values()))
        for request in requests:
            self.assertEqual(request.get_method(), "GET")
            self.assertIsNone(request.data)
            self.assertEqual(dict(request.header_items()), {"User-agent": "PublicDatasetReader/1.0"})

    def test_offline_preparation_and_missing_coordinates_guard(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            raw = root / "raw"
            raw.mkdir()
            csv_text = io.StringIO()
            csv_text.write("Publisher banner\n")
            writer = csv.writer(csv_text)
            writer.writerow(["Customer", "Generator Capacity", "Postcode", "Consumption Category", "date", *END_LABELS, "Row Quality"])
            for day in range(1, 32):
                writer.writerow(["1", "3.78", "private-location-marker", "GG", f"{day:02}/07/2012", *(["0.1"] * 48), ""])
                writer.writerow(["1", "3.78", "private-location-marker", "GC", f"{day:02}/07/2012", *(["0.2"] * 48), ""])
                writer.writerow(["1", "3.78", "private-location-marker", "CL", f"{day:02}/07/2012", *(["0.3"] * 48), ""])
            with zipfile.ZipFile(raw / "Data.zip", "w") as archive:
                archive.writestr(sample.MEMBER, csv_text.getvalue())
                archive.writestr("../unwanted.txt", "must never extract")
            (raw / "ausgrid-notes.pdf").write_bytes(b"fixture")
            manifest = {"retrievalSource": "test mirror", "files": [
                {"file": name, "sha256": hashlib.sha256((raw/name).read_bytes()).hexdigest()}
                for name in sample.URLS]}
            (root / "source-manifest.json").write_text(json.dumps(manifest))
            with patch("urllib.request.urlopen", side_effect=AssertionError("Unexpected network")), patch("urllib.request.build_opener", side_effect=AssertionError("Unexpected network")):
                result = sample.prepare(root)
                hourly_file = prepare_hourly(root)
            hourly_rows = parse_hours(hourly_file.read_text())
            self.assertEqual(len(hourly_rows), 744)
            self.assertAlmostEqual(hourly_rows[0][1], .2)
            self.assertAlmostEqual(hourly_rows[0][2], 1.0)
            self.assertNotIn("private-location-marker", hourly_file.read_text())
            self.assertEqual(result["validActualHours"], 744)
            self.assertEqual(result["coveragePercent"], 100)
            output = root / "prepared"
            self.assertNotIn("private-location-marker", (output / "observations.json").read_text())
            config = Experiment.model_validate_json((output / "experiment.json").read_text())
            self.assertIsNone(config.latitude)
            with self.assertRaises(ValueError):
                Experiment.model_validate({**config.model_dump(), "latitude": 32})
            archive = Archive(output / "archive.sqlite")
            try:
                self.assertEqual(archive.forecasts(), [])
            finally:
                archive.close()
            args = parser().parse_args(["--store", str(output / "archive.sqlite"), "capture-open-meteo"])
            with patch("urllib.request.urlopen") as http, self.assertRaisesRegex(ValueError, "coordinates"):
                run(args)
            http.assert_not_called()
            baseline = json.loads((output / "persistence-reference.json").read_text())
            self.assertEqual(baseline["pairedHours"], 720)
            self.assertEqual(baseline["metrics"]["maeKwh"], 0)
            self.assertFalse((root / "unwanted.txt").exists())
            with self.assertRaisesRegex(ValueError, "already exist"):
                sample.prepare(root)
            (raw / "ausgrid-notes.pdf").write_bytes(b"changed")
            with self.assertRaisesRegex(ValueError, "checksum"):
                sample.prepare(root)


if __name__ == "__main__":
    unittest.main()
