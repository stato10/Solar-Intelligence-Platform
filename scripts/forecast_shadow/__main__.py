"""Run from repository root: python -m scripts.forecast_shadow --help"""
import argparse
import json
import sqlite3
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

from pydantic import ValidationError

from apps.engine.src.forecast_evaluation import Experiment, ForecastPayload, Observation, evaluate
from .collectors import normalize_open_meteo
from .store import Archive

MAX_BYTES = 20_000_000


def read_json(path):
    with Path(path).open("rb") as handle:
        raw = handle.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError("Input exceeds 20 MB; split into smaller imports")
    return json.loads(raw)


def parser():
    cli = argparse.ArgumentParser(description="Local forecast shadow archive; never changes production recommendations")
    cli.add_argument("--store", type=Path, required=True, help="Separate experiment SQLite file")
    commands = cli.add_subparsers(dest="command", required=True)
    init = commands.add_parser("init", help="Freeze site, providers and PV model assumptions")
    init.add_argument("--config", required=True)
    commands.add_parser("capture-open-meteo", help="Capture one current forecast using configured coordinates")
    forecast = commands.add_parser("import-forecast", help="Import normalized future GHI; capture time is recorded now")
    forecast.add_argument("--input", required=True)
    actual = commands.add_parser("import-actuals", help="Import a telemetry export with explicit source provenance")
    actual.add_argument("--input", required=True)
    actual.add_argument("--source", required=True)
    actual.add_argument("--site-id", required=True, help="Confirm the site used to export the telemetry")
    actual.add_argument("--kind", choices=["measured", "synthetic"], required=True)
    report = commands.add_parser("report", help="Evaluate common hours and complete UTC days")
    report.add_argument("--start", required=True, help="Inclusive UTC hour, e.g. 2026-09-14T00:00:00Z")
    report.add_argument("--end", required=True, help="Exclusive UTC hour")
    report.add_argument("--output", type=Path, required=True, help="New JSON report path (never overwrite)")
    return cli


def run(args):
    config = Experiment.model_validate(read_json(args.config)) if args.command == "init" else None
    archive = Archive(args.store, config)
    try:
        if args.command == "init":
            return {"status": "initialized", "siteId": archive.config.siteId, "dataKind": archive.config.dataKind}
        if args.command == "capture-open-meteo":
            if archive.config.latitude is None or archive.config.longitude is None:
                raise ValueError("Live capture needs actual site coordinates; historical-only archives have none")
            if archive.config.dataKind != "operational":
                raise ValueError("Live capture requires an operational experiment")
            if archive.config.providers.get("open-meteo") != "best-match":
                raise ValueError("Configure open-meteo: best-match before capturing")
            query = urllib.parse.urlencode({"latitude": archive.config.latitude, "longitude": archive.config.longitude,
                                           "hourly": "shortwave_radiation", "timezone": "UTC", "timeformat": "unixtime",
                                           "forecast_days": 7, "models": "best_match"})
            with urllib.request.urlopen("https://api.open-meteo.com/v1/forecast?" + query, timeout=20) as response:
                raw_bytes = response.read(MAX_BYTES + 1)
            if len(raw_bytes) > MAX_BYTES:
                raise ValueError("Provider response too large")
            raw = json.loads(raw_bytes)
            captured_at = datetime.now(timezone.utc)  # Availability recorded after the full download.
            payload = normalize_open_meteo(raw, archive.config, captured_at)
            run_id = archive.add_forecast(payload, raw, captured_at)
            return {"status": "captured", "runId": run_id, "hours": len(payload.points)}
        if args.command == "import-forecast":
            raw = read_json(args.input)
            payload = ForecastPayload.model_validate(raw)
            run_id = archive.add_forecast(payload, raw, datetime.now(timezone.utc))
            return {"status": "captured", "runId": run_id, "hours": len(payload.points)}
        if args.command == "import-actuals":
            if args.site_id != archive.config.siteId:
                raise ValueError("Telemetry export site must match the experiment")
            raw = read_json(args.input)
            # Existing GET /api/v1/telemetry/sites/:siteId/readings returns this envelope.
            if isinstance(raw, dict) and raw.get("success") is True:
                raw = raw.get("data")
            if not isinstance(raw, list) or not raw or len(raw) > 100_000:
                raise ValueError("Expected 1–100000 telemetry reading objects")
            items = [Observation.model_validate(item) for item in raw]
            batch = archive.add_observations(items, args.source, args.kind, datetime.now(timezone.utc))
            return {"status": "imported", "batchId": batch, "readings": len(items)}
        if args.command == "report":
            end = datetime.fromisoformat(args.end.replace("Z", "+00:00"))
            if end.tzinfo is None or end > datetime.now(timezone.utc):
                raise ValueError("Report end must be an elapsed hour with an explicit timezone")
            # One read transaction keeps the report and its fingerprint on the same archive snapshot.
            archive.db.execute("BEGIN")
            result = evaluate(archive.config, archive.forecasts(), archive.observations(),
                              datetime.fromisoformat(args.start.replace("Z", "+00:00")), end)
            result["archiveFingerprint"] = archive.fingerprint()
            archive.db.commit()
            args.output.parent.mkdir(parents=True, exist_ok=True)
            with args.output.open("x", encoding="utf-8") as handle:
                json.dump(result, handle, indent=2, allow_nan=False)
                handle.write("\n")
            return {"status": "reported", "report": str(args.output), "validActualHours": result["validActualHours"],
                    "dataKind": result["dataKind"]}
    finally:
        archive.close()


def main():
    args = parser().parse_args()
    try:
        print(json.dumps(run(args)))
    except (ValueError, OSError, sqlite3.Error, urllib.error.URLError) as error:
        # Validation errors can contain whole inputs; keep failures bounded and free of raw telemetry.
        if isinstance(error, ValidationError):
            errors = error.errors(include_input=False, include_url=False, include_context=False)
            message = "; ".join(f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in errors[:5])
        else:
            message = str(error)
        print(f"Forecast experiment failed: {message}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
