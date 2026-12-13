"""Bounded anonymous download and separate offline preparation of a fixed public sample."""
import argparse
import hashlib
import json
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

from apps.engine.src.forecast_evaluation import Experiment, evaluate
from apps.engine.src.pvdaq_normalization import deduplicate_identical, normalize_minute_power
from .store import Archive

BASE = "https://oedi-data-lake.s3.amazonaws.com/"
# No caller-provided URL, headers, token, request body, or project metadata.
OBJECTS = {
    "systems_20250729.csv": "pvdaq/csv/systems_20250729.csv",
    "10_system_metadata.json": "pvdaq/csv/system_metadata/10_system_metadata.json",
    "metrics__system_10__part000.parquet": "pvdaq/parquet/metrics/metrics__system_10__part000.parquet",
    "system_10__date_2020_06_01.snappy.000.parquet":
        "pvdaq/parquet/pvdata/system_id=10/year=2020/month=6/day=1/system_10__date_2020_06_01.snappy.000.parquet",
    "system_10__date_2020_06_01.csv": "pvdaq/csv/pvdata/system_id=10/year=2020/month=6/day=1/system_10__date_2020_06_01.csv",
}
LICENSE = "https://creativecommons.org/licenses/by/4.0/"
DOI = "https://doi.org/10.25984/1846021"
MAX_FILE_BYTES = 2_000_000


class NoRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError("Unexpected redirect; no request sent to the new host")


def write_new(path, data):
    with path.open("x", encoding="utf-8") as handle:
        json.dump(data, handle, indent=2, allow_nan=False)
        handle.write("\n")


def fetch(directory):
    raw_dir = directory / "raw"
    raw_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = directory / "source-manifest.json"
    if manifest_path.exists():
        raise ValueError("Manifest already exists; use a new directory for a new capture")
    opener = urllib.request.build_opener(NoRedirects())
    records = []
    for filename, key in OBJECTS.items():
        request = urllib.request.Request(BASE + key, method="GET", headers={"User-Agent": "PublicDatasetReader/1.0"})
        with opener.open(request, timeout=20) as response:
            content = response.read(MAX_FILE_BYTES + 1)
            if len(content) > MAX_FILE_BYTES:
                raise ValueError("Public object exceeds the 2 MB download limit")
            last_modified = response.headers.get("Last-Modified")
        path = raw_dir / filename
        if path.exists():
            if path.read_bytes() != content:
                raise ValueError("Existing raw file differs; use a new directory, do not overwrite evidence")
        else:
            with path.open("xb") as handle:
                handle.write(content)
        records.append({"file": "raw/" + filename, "url": BASE + key, "bytes": len(content),
                        "sha256": hashlib.sha256(content).hexdigest(), "retrievedAt": datetime.now(timezone.utc).isoformat(),
                        "lastModified": last_modified})
    write_new(manifest_path, {"dataset": "PVDAQ", "doi": DOI, "license": LICENSE,
                             "attribution": "Deline, Chris, et al. (2021), Photovoltaic Data Acquisition (PVDAQ) Public Datasets, NREL/OEDI.",
                             "networkPolicy": "Fixed public-object GETs only; no project files, cookies or credentials transmitted",
                             "files": records})
    return {"downloadedObjects": len(records), "bytes": sum(r["bytes"] for r in records)}


def prepare(directory):
    # pyarrow is deliberately imported only for the offline operation.
    import pyarrow.parquet as pq

    manifest = json.loads((directory / "source-manifest.json").read_text(encoding="utf-8"))
    for filename in OBJECTS:
        record = next((r for r in manifest["files"] if r["file"] == "raw/" + filename), None)
        if record is None or hashlib.sha256((directory / "raw" / filename).read_bytes()).hexdigest() != record["sha256"]:
            raise ValueError("Raw source checksum mismatch")
    raw = directory / "raw"
    metadata = json.loads((raw / "10_system_metadata.json").read_text())
    metrics = pq.ParquetFile(raw / "metrics__system_10__part000.parquet").read().to_pylist()
    metric = next(m for m in metrics if m["metric_id"] == 423 and m["system_id"] == 10)
    if (metric["units"], metric["raw_units"], metric["aggregation_type"], metric["calc_scale"], metric["calc_offset"]) != ("W", "W", "avg", 1.0, 0.0):
        raise ValueError("Unexpected AC-power metadata; do not guess scaling")
    table = pq.ParquetFile(raw / "system_10__date_2020_06_01.snappy.000.parquet").read().to_pylist()
    samples = [(r["utc_measured_on"].replace(tzinfo=timezone.utc), r["value"]) for r in table if r["metric_id"] == 423]
    raw_power_rows = len(samples)
    samples, duplicate_rows = deduplicate_identical(samples)
    alignment = metadata["Inverters"]["Inverter 0"].get("time_interval") or "unknown"
    if alignment not in ("L", "R", "unknown"):
        raise ValueError("Unsupported source timestamp alignment")
    readings, quality = normalize_minute_power(samples, "pvdaq-10", alignment)
    output = directory / "prepared"
    output.mkdir(exist_ok=True)
    outputs = ("observations.json", "quality-report.json", "experiment.json", "archive.sqlite", "coverage-report.json")
    if any((output / name).exists() for name in outputs):
        raise ValueError("Prepared artifacts already exist; keep the earlier evidence")
    config = Experiment(siteId="public-pvdaq-10", capacityKw=float(metadata["System"]["power"]),
                        performanceRatio=0.8, latitude=float(metadata["Site"]["latitude"]),
                        longitude=float(metadata["Site"]["longitude"]), providers={"open-meteo": "best-match"},
                        actualSource="pvdaq-10", dataKind="operational")
    write_new(output / "observations.json", [o.model_dump(mode="json") for o in readings])
    quality.update({"systemId": 10, "powerMetricId": 423, "sourceUnit": "W", "sampleMinutes": 1,
                    "rawPowerRows": raw_power_rows, "identicalDuplicateRowsRemoved": duplicate_rows,
                    "timeBasis": "source utc_measured_on; no inferred timezone conversion",
                    "purpose": "historical measured-source integration fixture; no forecast accuracy claim",
                    "license": LICENSE, "doi": DOI,
                    "changes": "Filter AC power; aggregate complete 15-minute blocks; retain missing/negative/uncertain quality flags"})
    write_new(output / "quality-report.json", quality)
    write_new(output / "experiment.json", config.model_dump(mode="json"))
    archive = Archive(output / "archive.sqlite", config)
    try:
        archive.add_observations(readings, "pvdaq-10", "measured", datetime.now(timezone.utc))
        start = readings[0].timestamp.replace(minute=0)
        end = (readings[-1].timestamp + timedelta(hours=1)).replace(minute=0)
        result = evaluate(config, [], archive.observations(), start, end)
        result["archiveFingerprint"] = archive.fingerprint()
        result["samplePurpose"] = "historical data-quality verification; forecasts intentionally absent"
        write_new(output / "coverage-report.json", result)
    finally:
        archive.close()
    return quality


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description="Public PVDAQ data only; separate anonymous fetch and offline preparation")
    cli.add_argument("command", choices=["fetch", "prepare"])
    cli.add_argument("--directory", type=Path, default=Path("local-data/pvdaq"))
    args = cli.parse_args()
    print(json.dumps(fetch(args.directory) if args.command == "fetch" else prepare(args.directory), indent=2))
