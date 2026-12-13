# Task 9.6 — Forecast shadow experiment

Status: done — infrastructure verified; operational 30-day trial not started

## Goal
Compare forecasts available before each target hour with measured PV energy,
without changing production recommendations or the annual PVGIS baseline.

## Scope
An operator CLI, a separate local SQLite experiment archive, a deterministic
Python evaluator, synthetic acceptance tests, and a runnable example. Support
Open-Meteo capture and a normalized forecast import boundary for WeatherNext or
other providers. Import real interval readings from the existing telemetry API
JSON shape. No production database migration, dispatch/control, paid cloud job,
automatic scheduling, or supplier selection changes.

## Inputs and sources
- Existing telemetry contract: interval-start UTC, productionWh, intervalMinutes.
- Existing providers supply weather; weather irradiance is not PV energy.
- [Google access guide](https://developers.google.com/weathernext/guides/access-forecast):
  operational access requires allowlisting. A WeatherNext live connector cannot
  be called verified before credentials/access and variable mapping are tested.
- [Open-Meteo documentation](https://open-meteo.com/en/docs): validate radiation
  units and preceding-hour timestamp semantics before implementing its adapter.

## Design and validation plan
Record capture time locally and reject past targets on import; never score a
forecast downloaded after its target. Archive forecast runs without replacement.
Use UTC hours and UTC days explicitly. Require complete, nonoverlapping measured
interval coverage; missing/offline/curtailed/estimated readings are not zero.
Compare each provider on the same matched hours in each lead-time band, while
reporting unmatched coverage. Separate synthetic data from measured results.
Report MAE, RMSE, capacity-normalized RMSE, signed bias, daily energy errors and
sample coverage. No automatic provider promotion or claimed 30-day result.

Done when unit and CLI integration tests cover leakage, missing data, interval
alignment, duplicates, common cohorts, zero production and reproducibility;
existing engine golden tests pass; the documented example executes locally.

## Operator runbook

Run commands from the repository root using Python with the engine requirements
installed (`.venv\Scripts\python.exe` on this Windows workspace). This is an
operator tool, not a public web/API route. Keep archives under ignored `tmp/` or
another private data directory; they contain site coordinates and production.

### 1. Verify the synthetic example

```powershell
.\.venv\Scripts\python.exe -m scripts.forecast_shadow.demo --output-dir tmp/forecast-shadow-demo
```

Use a new output directory on repeated runs. The example produces
`synthetic.sqlite` and `report.json`: 48 expected hours, 47 complete measured-like
hours, and one complete common UTC day in the 24–48h band. Both providers and all
observations are synthetic. These are acceptance-test results, not evidence that
one commercial provider is more accurate.

### 2. Freeze an operational experiment

Historical measured-data archives may omit both coordinates, as in the
[aligned Ausgrid sample](ausgrid-aligned-sample.md). Live capture requires both
actual site coordinates and rejects missing coordinates before any provider call.
Never fill in guessed coordinates for an anonymous household.

Copy `scripts/forecast_shadow/experiment.example.json` into a private working
directory. Replace site ID, coordinates, installed capacity and performance ratio
with the chosen site's values. The supplied coordinates and sizes are examples.
Keep `providers` as the exact candidate/model pairs for the experiment. To test
only collection first, use just `open-meteo: best-match`; this is not a comparative
benchmark. Changing config requires a new archive to avoid mixing assumptions.

```powershell
.\.venv\Scripts\python.exe -m scripts.forecast_shadow --store tmp/shadow/site.sqlite init --config tmp/shadow/experiment.json
.\.venv\Scripts\python.exe -m scripts.forecast_shadow --store tmp/shadow/site.sqlite capture-open-meteo
```

The collector requests seven days of hourly shortwave radiation at the configured
coordinates. It verifies units and UTC, shifts preceding-hour means to interval
start, discards already-started hours and null radiation, and archives both the
raw response and normalized forecast. Zero radiation is retained. Open-Meteo's
best-match model can evolve; its name is a selection strategy, not a guaranteed
fixed numerical model release. Review provider service/access terms for your use.

### 3. Add WeatherNext or another provider

`import-forecast --input <file>` accepts a normalized JSON object:

| Field | Contract |
| --- | --- |
| `siteId` | Exact configured site ID |
| `provider`, `modelVersion` | Exact configured pair |
| `statistic` | `mean` (default); do not mix ensemble quantiles into this experiment |
| `issuedAt` | Optional provider-reported timezone-aware issue time; null when unknown |
| `points` | 1–384 unique hourly entries |
| `points[].start` | ISO timestamp with explicit offset, aligned to a UTC hour |
| `points[].ghiWm2` | Finite numeric mean GHI for the target hour, 0–2000 W/m² |

Normalize upstream data to **interval-start, hourly mean GHI in W/m²** first.
Never pass accumulated radiation in J/m² or instantaneous irradiance as an hourly
mean. The WeatherNext adapter must verify its dataset's variable semantics and
ensemble aggregation. The CLI records capture time after reading the file; it
does not accept caller-supplied `capturedAt`. Every target must still be in the
future and less than 15 days ahead. A historical download cannot silently become
an operational forecast. Time spent before local import is conservatively counted
as unavailable time, even when the provider published the forecast earlier.

Google's operational allowlisting and a verified WeatherNext variable mapping are
prerequisites to real WeatherNext capture. The generic import boundary exists;
the authenticated WeatherNext cloud connector is not implemented or validated.
Tomorrow.io likewise needs a verified normalizer before joining this experiment.

### 4. Import actual readings

Export the authenticated existing endpoint
`GET /api/v1/telemetry/sites/{siteId}/readings?hours=168` for the chosen site.
The operator must supply authorization through the normal API workflow; this CLI
does not read account credentials. The API exposes up to seven days per request,
so retain/import exports regularly during a 30-day experiment.

```powershell
.\.venv\Scripts\python.exe -m scripts.forecast_shadow --store tmp/shadow/site.sqlite import-actuals --input tmp/shadow/readings.json --site-id YOUR_SITE_ID --source solaredge --kind measured
```

Accepts the existing `{success:true,data:[...]}` envelope or a list. Each item has
`timestamp` (UTC interval start), `productionWh`, `intervalMinutes` (15, 30 or 60),
and optional `source` and `quality`. If present, `source` must match the declared
source. The site confirmation must match config. Mock sources cannot be labelled
measured. Sources without embedded identity remain operator-attested exports;
the CLI cannot independently prove their origin or site ownership.

All intervals must have ended before import. Remove the current incomplete
interval from a recent export before importing. Duplicate/overlapping intervals
fail the batch, rather than inflating energy. Use quality `missing`, `offline`,
`curtailed` or `estimated` to exclude a reading's whole hour. Missing quality
defaults to `valid`; outage or curtailment flags cannot be inferred reliably from
zero energy alone and must come from site evidence. Late corrections replace
the current reading, retain their import batch, and change the archive fingerprint.

### 5. Evaluate an elapsed window

```powershell
.\.venv\Scripts\python.exe -m scripts.forecast_shadow --store tmp/shadow/site.sqlite report --start 2026-09-14T00:00:00Z --end 2026-10-14T00:00:00Z --output tmp/shadow/report-30-days.json
```

Replace dates with the actual experiment window; the end must have elapsed. The
report path must be new. UTC days are explicit, not Israel civil days. For each
target/provider/lead band, choose the latest locally captured eligible forecast.
Lead bands are [0,6), [6,24), [24,48), [48,168), [168,360) hours. Different bands
must not be pooled to claim a single provider score. Primary scores use the exact
same complete measured hours across **all configured providers**. A missing
candidate yields zero common hours and null metrics, not a fabricated comparison.

The report includes hourly MAE, RMSE, signed bias (predicted minus actual), and
capacity-normalized RMSE. Its denominator is installed kW × one hour; it is not
normalized by mean measured output. Positive-production metrics are also shown
to expose dilution by night-time zero values. Daily energy errors require 24
common UTC hours; percentage error is null when daily actual energy is zero.
Coverage, sample counts, frozen assumptions and an archive fingerprint accompany
every report. It does not select or promote a provider automatically.

### Suggested 30-day procedure

See the [live source readiness review](forecast-live-readiness.md) for current
source findings and launch gates. As of 2026-09-13, no suitable ongoing public
measured-site feed has been verified; collection has not started.

After choosing a real site and obtaining provider access, capture candidates at
the same hourly cadence, import complete telemetry daily, and retain raw archives.
This tool performs one capture per invocation; no background task has been started.
Missing capture runs remain visible through coverage. Evaluate fixed elapsed
windows with enough common samples in each band, stratify by season/site and
conditions, and investigate systematic bias before changing the live forecast
provider. Thirty days alone does not prove year-round superiority.

## Model and architecture limits

All scoring and conversion lives in `apps/engine/src/forecast_evaluation.py`.
Provider I/O and persistence live in `scripts/forecast_shadow`; no network is
performed by the engine. SQLite is a separate research archive, not a production
Prisma database or a new HTTP service. No new dependencies are required.

For comparable PV-energy scores, both providers use `ghi-linear-v1`:
`hourly kWh = GHI W/m² / 1000 × installed kW × fixed performance ratio`.
This is an uncalibrated research baseline. It omits tilted-plane transposition,
shading, temperature, clipping and operational curtailment. It therefore measures
the **weather-to-PV pipeline**, not pure weather or irradiance accuracy. Use a
validated common PV model or measured irradiance before making stronger claims.
PVGIS remains the annual baseline in the production application.

## Archive schema (local v1)
- `experiment`: one frozen JSON config.
- `forecasts`: content-addressed run ID, normalized JSON and raw provider JSON;
  SQL triggers reject updates/deletes through this archive.
- `observation_batches`: content-addressed source/kind/items with import time.
- `observations`: current version per UTC interval start; batches retain revisions.

This is an operator-owned file, not a tamper-proof audit service. Preserve archive
backups for later review. Run one writer at a time; the report reads one database
snapshot. Hashes identify the inputs, not cryptographic proof of measurement.

## Verification report — 2026-09-13
- 18 deterministic evaluation tests passed.
- 12 archive/normalizer/CLI integration tests passed, including the existing
  telemetry response envelope, capture with a mocked HTTP transport, SQL
  append-only enforcement, source checks, correction auditing and report replay.
- 13 existing engine golden scenarios and 13 API-engine contract scenarios passed.
- Python compile checks passed. The synthetic demo ran locally and produced the
  documented 47/48 complete hours and one complete day-ahead UTC day.
- Fixed archive connection cleanup on invalid configuration, verified on Windows.
- CI includes both new test suites. No web/API runtime code or dependency changes
  were required for this task; prior Upgrade Studio changes remain intact.

Open acceptance gates: actual site selection and reviewed energy readings,
operational provider access, live Open-Meteo capture, WeatherNext normalizer/cloud
access validation, and real 30-day collection. The HTTP transport test was mocked;
no live-provider performance result is claimed. See TODO 9.7.
