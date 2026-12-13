# Task 9.9 — Explicitly aligned public measurements

Status: done — local measured-data timing gate closed for this winter sample

Goal: close the interval-timing data gate using documented measured energy,
without changing operational forecast anti-leakage rules or disclosing project data.

Scope: one anonymous Ausgrid customer, a fixed winter-month sample, an offline
normalizer, local archive and quality report. Raw data remains under ignored
`local-data/`. Download data only; no repository/code/configuration is uploaded.

Evidence: Ausgrid's August 2014 notes explicitly define 0:30 as energy in kWh
for the half hour ending at 0:30; the last 0:00 column covers 23:30–24:00.
GG means gross solar generation. A blank Row Quality means actual meter readings;
NA means estimated/substituted data. The notes specify EST and summer EDT, so
this first importer is deliberately restricted to July/August (UTC+10, no NSW
DST transition), rather than guessing how repeated/skipped clock hours were stored.

The original Ausgrid landing page currently returns 404. Use the publicly hosted
mirror of the original CSV and publisher-authored PDF, record exact URLs and
checksums, and explicitly retain the mirror provenance. Do not call it a current
first-party download or attempt customer re-identification.

Done when an actual sample has verified energy units and interval mapping,
preserves zero versus missing/estimated values, imports into the separate local
archive and yields nonzero eligible-hour coverage, with tests and source notes.
No forecast accuracy claim without genuine archived forecast provenance.

## Inputs and constraints

Uses the existing `Observation`, hourly aggregation and separate SQLite archive.
No production API, database schema, recommendation or web-interface change.
The historical experiment may omit both coordinates. A single coordinate is
invalid, and live forecast capture rejects absent coordinates before networking.
The sample's postcode is discarded during normalization; no geocoding is performed.

Source references checked on 2026-09-13:

- [Government catalog](https://data.gov.au/data/en/dataset/nsw-solar-home-electricty-data):
  dataset attribution and listed Creative Commons Attribution 3.0 Australia license.
- [UNSW data description](https://unsw-ceem.github.io/DARTH-docs/ausgrid300/):
  description of the three annual files and generation/consumption categories.
- [Public mirror](https://github.com/rockey-abhishek/Ausgrid-Dataset):
  `Data.zip` and publisher-authored August 2014 notes PDF. The importer uses only
  `RawData/2012-2013 Solar home electricity data v2.csv` inside the ZIP.

The hashes establish reproducibility of downloaded bytes, not independent
authentication against an unavailable publisher checksum. The source is historical
Australian residential data, not a representative Israeli production benchmark.

## Operator runbook

Run from the repository root with the engine Python environment:

```powershell
.\.venv\Scripts\python.exe -m scripts.forecast_shadow.ausgrid_sample fetch
.\.venv\Scripts\python.exe -m scripts.forecast_shadow.ausgrid_sample prepare
```

Downloads total 14,659,168 bytes for the verified snapshot. Only two fixed public
GET requests are sent, with no credentials, request body or project files. The
host can see ordinary connection information such as IP address and requested
public file paths. Redirects are rejected. Preparation is entirely offline and
streams the one CSV; it never executes downloaded code or extracts ZIP paths.

Both commands accept `--directory` for a fresh private output directory. The
default `local-data/ausgrid/` is ignored by Git, including all derived outputs.
Use a new ignored directory for a new snapshot; existing manifests and prepared
artifacts are protected against overwrite. Preparation verifies source hashes.

Artifacts under `local-data/ausgrid/`:

- `source-manifest.json`: exact source URLs, retrieval times, sizes and SHA-256.
- `raw/`: the two public source files.
- `prepared/experiment.json`, `observations.json`, `archive.sqlite`: anonymous
  selected site, normalized observations and local revision-aware archive.
- `prepared/coverage-report.json`: eligible measured hours and archive fingerprint.
- `prepared/persistence-reference.json`: offline previous-day baseline and limits.

## Report and audit

Actual run: anonymous customer 1, 3.78 kW, July 2012; 31 local days,
1,488 half-hour readings, 744 eligible measured hours, 100% interval coverage.
UTC interval is `[2012-06-30T14:00:00Z, 2012-07-31T14:00:00Z)`.
Zero is retained as valid; missing and estimated intervals are excluded. The
selected source rows all pass those checks. Coverage is a data-completeness
result, not a forecast accuracy score or proof of meter calibration.

Historical persistence pairs 720 hours, predicting each hour from the same UTC
hour 24 hours earlier. MAE is 0.156157 kWh/hour and RMSE 0.387671 kWh/hour.
For 300 hours with positive actual production, MAE is 0.374777 kWh/hour and RMSE
0.600578 kWh/hour. Nighttime zeros therefore cannot hide the daytime result.
This assumes previous readings were available after their intervals; their
historical delivery times are not known. No fake captured forecast is inserted;
Open-Meteo/WeatherNext comparison remains unavailable.

Created: engine normalizer and its tests, fixed-source CLI and its tests, this
runbook. Modified: experiment coordinate validation, live-capture guard, CI,
README, forecast runbook, testing strategy and task tracker.

Validation passed: 4 Ausgrid engine tests, 16 archive/CLI/privacy tests, 18 forecast
evaluation tests, 9 PVDAQ tests, 13 engine golden scenarios, 13 engine API contract
smoke scenarios and Python compilation. CI includes the new offline tests and
requires no public downloads. Audit found no production contract/schema changes;
deterministic calculations remain in the Python engine. Local source and derived
data are excluded from Git.

Done criteria satisfied: documented units and end-label timing, quality-preserving
import, real nonzero coverage, repeatable reports, privacy checks and regression
checks. Remaining: Task 9.7 needs a site with ongoing measurements and known
coordinates, genuine pre-target forecasts and common-hour collection. This
historical sample establishes the data pipeline; it does not complete that trial.
