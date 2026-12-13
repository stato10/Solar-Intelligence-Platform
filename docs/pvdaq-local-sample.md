# Task 9.8 — Public PVDAQ sample

Status: done — isolated reference-data import; forecast scoring remains gated

Goal: obtain a small public measured PV dataset, document its provenance and
normalize it locally for the shadow experiment without disclosing project data.

Scope: anonymous public HTTPS GET requests to the OEDI data bucket, raw files and
manifests under ignored `local-data/`, an offline converter, acceptance tests and
a data-quality report. No source code, credentials, local configuration, repository
identity or user telemetry is sent to the dataset host. No upload, registration,
cloud analysis, product database write, git push or deployment.

The remote host can observe ordinary download metadata such as the network IP,
requested public object and request time; this workflow does not claim anonymity.
Downloaded files are data only and are never executed. Record URL, retrieval time,
size and SHA-256 for reproducibility. Keep source and transformation attribution.

Done when a bounded real sample has been downloaded, units and timestamp metadata
checked, ambiguous records explicitly excluded from scoring, records normalized
without invented missing values, imported into a separate local archive, and
quality/limitations documented.
Historical production is not evidence of operational forecast accuracy; do not
fabricate past forecast captures or weaken anti-leakage checks.

## Selected public source
- Dataset: [PVDAQ, NREL/OEDI](https://data.openei.org/submissions/4568),
  [DOI 10.25984/1846021](https://doi.org/10.25984/1846021).
- Attribution: Deline, Chris, et al. (2021), *Photovoltaic Data Acquisition (PVDAQ)
  Public Datasets*, NREL, distributed through OEDI.
- Source links [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Preserve
  attribution and identify transformations in any distributed dataset derivative.
- System 10, NREL CIS-1, 1.12 kW DC, Golden, Colorado.
- Source day: 2020-06-01 local standard time; explicit source UTC spans
  2020-06-01 07:00 to 2020-06-02 06:59. No inferred DST conversion was applied.
- Channel 423: average AC power in W, scale 1, offset 0, checked against the
  published Parquet metric table. Raw local timestamps and source UTC both remain
  in the unchanged downloaded source file.

## Local organization
Everything below `local-data/` is excluded from Git:
```text
local-data/pvdaq/
  source-manifest.json       # Five source URLs, download times, sizes, SHA-256
  raw/                      # Selected unmodified public data and metadata
  candidate-review/         # Earlier candidates, not included in the experiment
  prepared/
    observations.json       # Normalized quarter-hour records with quality flags
    quality-report.json     # Duplicates, negatives, alignment and coverage
    experiment.json         # Public site only; no user configuration or credentials
    archive.sqlite          # Separate experiment store; no product DB changes
    coverage-report.json    # Explicitly no eligible forecast comparison
```

The candidate-review CSV for system 10000 has daily aggregates, unsuitable for
hourly evaluation. System 1283's metadata did not resolve the alignment question.
Neither candidate was imported into the selected archive.

## Reproducible commands
Run from the repository root. The optional Parquet reader is installed in the
local virtual environment; no production requirements were changed.
```powershell
.\.venv\Scripts\python.exe -m pip install -r scripts/forecast_shadow/requirements-pvdaq.txt
.\.venv\Scripts\python.exe -m scripts.forecast_shadow.pvdaq_sample fetch --directory local-data/pvdaq
.\.venv\Scripts\python.exe -m scripts.forecast_shadow.pvdaq_sample prepare --directory local-data/pvdaq
```
Use a new directory for a fresh download: existing manifests and prepared outputs
are not replaced. `fetch` makes only five fixed, anonymous HTTPS GET requests to
the public OEDI S3 host, each capped at 2 MB. It refuses redirects, has no
caller-supplied URL, and does not load `.env`, cookies, API keys, repository
configuration, or local code into any request. It records hashes and attribution.
`prepare` performs no network calls; it checks hashes before processing.

## Results and quality decisions — 2026-09-13
- Five selected source objects downloaded: 806,666 bytes total.
- 2,880 AC-power rows contained 1,440 identical duplicate rows. An explicit
  exact-match deduplication leaves 1,440 unique minute samples. Conflicting
  duplicate values would fail conversion; the raw file is preserved unchanged.
- 96 complete quarter-hour groups; no missing minute groups in this source day.
- 42 quarters have negative net AC energy. These remain null/flagged in the
  nonnegative production contract; they are not silently converted to zero.
- The source inverter `time_interval` is empty. A left-positioned reference
  aggregation is clearly marked `estimated`; all 96 quarters are excluded from
  measured forecast scoring. The computed positive-energy reference sum is
  4.473555 kWh, **not a verified daily production total**.
- No historical forecasts were invented/imported. The coverage report correctly
  has zero eligible actual hours and null forecast metrics. This validates the
  ingestion and exclusion path, not forecast accuracy.

Verification: nine normalization tests, fourteen archive/download/CLI tests,
Python compile, thirteen engine golden scenarios and thirteen API-engine contract
scenarios passed. The two new download tests verify fixed URLs, GET-only requests,
absence of request bodies/private headers, checksums and redirect refusal. Git
ignore checks confirm that raw/prepared data will not be staged by ordinary adds.

## Next data acceptance gate
Resolve this source's interval alignment from authoritative documentation or
select a source with explicit interval start/end semantics. Then review measurement
quality before enabling score eligibility. Archived predictions with issue-time
provenance are still required for a historical forecast benchmark. Keep the
operational anti-leakage boundary unchanged. This work did not publish the project,
upload files, share a repository, start a public server or run external analytics.
