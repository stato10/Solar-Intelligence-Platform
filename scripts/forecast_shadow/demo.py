"""Generate an explicitly synthetic two-day archive and report; never fetches data."""
import argparse
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

from apps.engine.src.forecast_evaluation import Experiment, ForecastPayload, Observation, evaluate
from .store import Archive


def create_demo(directory: Path):
    directory.mkdir(parents=True, exist_ok=True)
    store_path = directory / "synthetic.sqlite"
    report_path = directory / "report.json"
    if store_path.exists() or report_path.exists():
        raise ValueError("Use a new demo directory; existing artifacts will not be replaced")
    config = Experiment(siteId="synthetic-example", capacityKw=8, performanceRatio=0.8,
                        latitude=32.08, longitude=34.78, providers={"synthetic-a": "1", "synthetic-b": "1"},
                        actualSource="mock", dataKind="synthetic")
    archive = Archive(store_path, config)
    start = datetime(2026, 9, 1, tzinfo=timezone.utc)
    observations = []
    try:
        for day in range(2):
            target = start + timedelta(days=day)
            for provider, offset in (("synthetic-a", 0), ("synthetic-b", 50)):
                points = []
                for hour in range(24):
                    ghi = max(0, 600 - abs(hour - 12) * 100)
                    points.append(dict(start=target + timedelta(hours=hour), ghiWm2=ghi + (offset if ghi else 0)))
                payload = ForecastPayload(siteId=config.siteId, provider=provider, modelVersion="1", points=points)
                archive.add_forecast(payload, {"synthetic": True}, target - timedelta(days=1))
            for hour in range(24):
                ghi = max(0, 600 - abs(hour - 12) * 100)
                for minute in (0, 15, 30, 45):
                    if day == 1 and hour == 12 and minute == 15:
                        continue  # One missing quarter-hour excludes the full hour and UTC day.
                    observations.append(Observation(timestamp=target + timedelta(hours=hour, minutes=minute),
                                                    productionWh=ghi * 8 * .8 / 4, intervalMinutes=15, source="mock"))
        archive.add_observations(observations, "mock", "synthetic", start + timedelta(days=2))
        result = evaluate(config, archive.forecasts(), archive.observations(), start, start + timedelta(days=2))
        result["archiveFingerprint"] = archive.fingerprint()
        with report_path.open("x", encoding="utf-8") as handle:
            json.dump(result, handle, indent=2)
            handle.write("\n")
        return report_path
    finally:
        archive.close()


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description="Synthetic acceptance example, not a provider benchmark")
    cli.add_argument("--output-dir", type=Path, required=True)
    args = cli.parse_args()
    print(create_demo(args.output_dir))
