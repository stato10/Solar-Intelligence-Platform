"""Offline, measured GG versus GC+CL export for the accepted winter sample."""
import csv
import hashlib
import io
import json
import zipfile
from pathlib import Path

from apps.engine.src.ausgrid_normalization import normalize_winter_rows
from apps.engine.src.forecast_evaluation import hourly_actuals
from .ausgrid_sample import MEMBER, URLS


def prepare(directory: Path):
    manifest = json.loads((directory / "source-manifest.json").read_text(encoding="utf-8"))
    for filename in URLS:
        record = next(r for r in manifest["files"] if r["file"] == filename)
        if hashlib.sha256((directory / "raw" / filename).read_bytes()).hexdigest() != record["sha256"]:
            raise ValueError("Source checksum mismatch")
    groups = {kind: [] for kind in ("GG", "GC", "CL")}
    with zipfile.ZipFile(directory / "raw" / "Data.zip") as archive:
        if archive.getinfo(MEMBER).file_size > 70_000_000:
            raise ValueError("Source CSV too large")
        with io.TextIOWrapper(archive.open(MEMBER), encoding="utf-8-sig") as source:
            next(source)
            for row in csv.DictReader(source):
                category = row["Consumption Category"]
                if row["Customer"] == "1" and row["date"].endswith("/07/2012") and category in groups:
                    groups[category].append({k: v for k, v in row.items() if k != "Postcode"})
    actuals = {}
    for category, rows in groups.items():
        if len(rows) != 31:
            raise ValueError("All three categories require 31 days")
        observations, _ = normalize_winter_rows(rows, "1", category)
        actuals[category] = hourly_actuals(observations)
        if len(actuals[category]) != 744:
            raise ValueError("Each channel must contain 744 complete measured hours")
    if set(actuals["GG"]) != set(actuals["GC"]) or set(actuals["GG"]) != set(actuals["CL"]):
        raise ValueError("Meter channels are not aligned")
    target = directory / "prepared" / "hourly-production-load.csv"
    with target.open("x", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["timestamp", "pvKwh", "loadKwh"])
        for stamp in sorted(actuals["GG"]):
            writer.writerow([stamp.isoformat(), round(actuals["GG"][stamp], 6), round(actuals["GC"][stamp] + actuals["CL"][stamp], 6)])
    return target


if __name__ == "__main__":
    print(prepare(Path("local-data/ausgrid")))
