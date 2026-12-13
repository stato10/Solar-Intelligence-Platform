"""Small anonymous sample from a disclosed public mirror; no project uploads."""
import argparse
import csv
import hashlib
import io
import json
import urllib.request
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

from apps.engine.src.ausgrid_normalization import END_LABELS, normalize_winter_rows, persistence_reference
from apps.engine.src.forecast_evaluation import Experiment, evaluate
from .pvdaq_sample import NoRedirects, write_new
from .store import Archive

URLS = {
    "Data.zip": "https://raw.githubusercontent.com/rockey-abhishek/Ausgrid-Dataset/main/Data.zip",
    "ausgrid-notes.pdf": "https://raw.githubusercontent.com/rockey-abhishek/Ausgrid-Dataset/main/Ausgrid%20solar%20home%20electricity%20data%20notes%20%28Aug%202014%29.pdf",
}
MEMBER = "RawData/2012-2013 Solar home electricity data v2.csv"


def fetch(directory):
    raw = directory / "raw"
    raw.mkdir(parents=True, exist_ok=True)
    if (directory / "source-manifest.json").exists():
        raise ValueError("Existing manifest; use a new directory")
    opener = urllib.request.build_opener(NoRedirects())
    records = []
    for filename, url in URLS.items():
        request = urllib.request.Request(url, method="GET", headers={"User-Agent": "PublicDatasetReader/1.0"})
        with opener.open(request, timeout=40) as response:
            data = response.read(20_000_001)
        if len(data) > 20_000_000:
            raise ValueError("Download exceeds 20 MB limit")
        target = raw / filename
        if target.exists():
            if target.read_bytes() != data:
                raise ValueError("Existing source differs; do not overwrite")
        else:
            with target.open("xb") as handle:
                handle.write(data)
        records.append({"file": filename, "url": url, "bytes": len(data),
                        "sha256": hashlib.sha256(data).hexdigest(), "retrievedAt": datetime.now(timezone.utc).isoformat()})
    write_new(directory / "source-manifest.json", {
        "publisher": "Ausgrid", "retrievalSource": "Public GitHub mirror; original landing page returned 404",
        "catalog": "https://data.gov.au/data/en/dataset/nsw-solar-home-electricty-data",
        "licenseAsListedInGovernmentCatalog": "Creative Commons Attribution 3.0 Australia",
        "attribution": "Ausgrid, Solar Home Electricity Data, 2012–2013; notes August 2014",
        "files": records,
    })
    return {"downloadedFiles": len(records), "bytes": sum(r["bytes"] for r in records)}


def prepare(directory):
    manifest = json.loads((directory / "source-manifest.json").read_text(encoding="utf-8"))
    for filename in URLS:
        record = next(r for r in manifest["files"] if r["file"] == filename)
        if hashlib.sha256((directory / "raw" / filename).read_bytes()).hexdigest() != record["sha256"]:
            raise ValueError("Source checksum mismatch")
    rows = []
    with zipfile.ZipFile(directory / "raw" / "Data.zip") as archive:
        item = archive.getinfo(MEMBER)
        if item.file_size > 70_000_000:
            raise ValueError("CSV exceeds 70 MB limit")
        # Stream only the named CSV; never extract ZIP paths or execute archive content.
        with io.TextIOWrapper(archive.open(item), encoding="utf-8-sig") as handle:
            next(handle)  # Publisher explanatory banner, followed by the CSV header.
            reader = csv.DictReader(handle)
            if reader.fieldnames[5:53] != END_LABELS or reader.fieldnames[-1] != "Row Quality":
                raise ValueError("Unexpected publisher column order")
            for row in reader:
                if row["Customer"] == "1" and row["Consumption Category"] == "GG":
                    day = datetime.strptime(row["date"], "%d/%m/%Y")
                    if day.year == 2012 and day.month == 7:
                        # Do not retain postcode or perform location lookup/re-identification.
                        rows.append({k: v for k, v in row.items() if k != "Postcode"})
    observations, capacity = normalize_winter_rows(rows, "1")
    if len(rows) != 31:
        raise ValueError("Expected a complete 31-day July sample")
    output = directory / "prepared"
    output.mkdir(exist_ok=True)
    if any(output.iterdir()):
        raise ValueError("Prepared artifacts already exist")
    config = Experiment(siteId="public-ausgrid-customer-1", capacityKw=capacity, performanceRatio=.8,
                        providers={"open-meteo": "best-match"}, actualSource="ausgrid-public-mirror")
    write_new(output / "observations.json", [o.model_dump(mode="json") for o in observations])
    write_new(output / "experiment.json", config.model_dump(mode="json"))
    archive = Archive(output / "archive.sqlite", config)
    try:
        archive.add_observations(observations, config.actualSource, "measured", datetime.now(timezone.utc))
        report = evaluate(config, [], archive.observations(), observations[0].timestamp,
                          observations[-1].timestamp + timedelta(minutes=30))
        report["archiveFingerprint"] = archive.fingerprint()
        report["dataProvenance"] = manifest["retrievalSource"]
        write_new(output / "coverage-report.json", report)
        write_new(output / "persistence-reference.json", persistence_reference(observations, capacity))
    finally:
        archive.close()
    return {"source": "Ausgrid public mirror", "customer": "anonymous 1", "days": len(rows),
            "capacityKw": capacity, "halfHours": len(observations), "validActualHours": report["validActualHours"],
            "coveragePercent": report["actualCoveragePercent"], "forecastComparison": "not yet available"}


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description="Fixed public Ausgrid winter sample; offline preparation")
    cli.add_argument("command", choices=["fetch", "prepare"])
    cli.add_argument("--directory", type=Path, default=Path("local-data/ausgrid"))
    args = cli.parse_args()
    print(json.dumps(fetch(args.directory) if args.command == "fetch" else prepare(args.directory), indent=2))
