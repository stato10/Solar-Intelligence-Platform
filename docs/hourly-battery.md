# Task 9.11 — Hourly battery comparison

Status: done — bounded hourly simulation; no live control or annual ROI claim

## Goal / scope
Import a documented hourly CSV and compare three battery capacities chronologically
in Upgrade Studio. Python parses and calculates; the stateless API transports it.
Use existing card, Input, Button and table patterns with background, border,
primary and muted-foreground tokens. No new dependencies, persistent uploads,
provider calls, equipment control or annual extrapolation.

## Input / deliverables
UTF-8 CSV with exact header `timestamp,pvKwh,loadKwh`, hourly interval-start
timestamps with explicit timezone, 24–1000 consecutive hours. Both energy columns
are required, nonnegative interval kWh; blanks are rejected, not zero-filled.
PV must be pre-curtailment available generation, load must be total household
consumption, not grid imports. User identifies measured or synthetic provenance.
Three sizes, AC charge/discharge power, round-trip efficiency, reserve, constant
rates and optional export kW limit. Show period totals and unmet data requirements.

## Validation and done criteria
Conservation, SOC/power/export bounds, zero battery, full reserve, losses,
missing/duplicate/unaligned times, bounded CSV and typed API validation tested.
Actual browser import/comparison and synthetic example complete without external
data requests. Public Ausgrid data may be converted locally only with both gross
generation and total consumption categories; never invent a measured load series.

## Method and scope limits

At each hour, PV first supplies load. Surplus charges the battery up to AC power
and remaining cycling capacity; load deficit discharges up to AC power and stored
energy. Charge and discharge efficiencies both equal sqrt(round-trip efficiency).
The locked backup reserve is removed from cycling capacity. Initial cycling SOC
is zero; remaining cycling energy has no financial credit at the period end.
Remaining surplus is exported up to the hourly kW limit times one hour, then
curtailed. No grid charging or battery export occurs. Results preserve losses
and negative savings when this self-consumption strategy is uneconomic.

This is chronological dispatch of hourly averages, not sub-hour equipment control
or economic optimization. Constant rates/capacity apply over the sample. No
degradation, existing battery operation, equipment compatibility, purchase costs,
taxes, dynamic tariffs or annual extrapolation. Hourly netting cannot resolve
within-hour generation/load timing. Inputs represent available pre-curtailment PV
and total load, not meter import/export columns; vendor-specific exports must be
mapped to the template. Measured provenance is a user declaration, not a service
verification of a meter or warranty.

## Local measured-data exercise

The existing verified public Ausgrid winter snapshot includes GG (gross solar),
GC (general consumption excluding controlled load), and CL (controlled load).
The publisher notes explicitly define these channels. The offline helper checks
the existing source hashes, reads only the named CSV member, discards postcode,
requires 31 days / 744 complete measured hours for every channel and sums GC+CL
for household load. No missing channel is assumed to be zero.

```powershell
.\.venv\Scripts\python.exe -m scripts.forecast_shadow.ausgrid_hourly
```

Run once after the existing Ausgrid preparation; it refuses to overwrite
`local-data/ausgrid/prepared/hourly-production-load.csv`. That 28,040-byte file
and `hourly-battery-report.json` are ignored by Git. The report records CSV hash,
assumptions and actual local API results. Source provenance and mirror limitations
remain as documented in `ausgrid-aligned-sample.md`. No new public download occurred.

Imported 744 hours from June 30 2012 14:00 UTC to July 31 14:00 UTC (exclusive):
295.702 kWh generation and 916.655 kWh consumption. The what-if retrofit assumes
all those loads can be served from PV/battery, including controlled loads; actual
gross-meter wiring/tariff and retrofit feasibility are not reconstructed. Observed
generation is treated as available PV; unobserved curtailment is not reconstructed.

Illustrative test assumptions: 5/10/15 kWh, 3 kW charge/discharge, 20% reserve,
90% efficiency, unlimited exports, import 0.6 and export 0.2 currency units/kWh.
Period savings were 35.129492 / 52.032050 / 53.839340 currency units respectively.
These are hypothetical period calculations on historical Australian readings,
not measured bill savings, actual Australian tariffs, or Israeli annual forecasts.

## Report and audit — 2026-09-14

Created engine module/tests, hourly DTO, web contract/component, synthetic CSV
template, API smoke, offline measured CSV converter and this document. Modified
engine router, API controller, web action/page, Ausgrid category normalizer/test,
CI, API contracts, testing strategy and task tracker. No new dependencies,
production schema changes, external messages, uploads or repository publication.

Passed: seven hourly engine tests, four Ausgrid normalization tests, sixteen
archive/CLI/privacy tests, thirteen golden scenarios, thirteen existing API-engine
contract scenarios, annual upgrades HTTP regression, new hourly HTTP smoke, Python
compile, web/API lint and build. Browser: synthetic data comparison, real CSV file
chooser import, 744-hour comparison, missing reading error, restored valid results,
desktop visual review and no captured console errors. React review checked component
boundaries, pending state, invalidation, labelled fields and semantic results table.
Connected Chrome was used because the agent-browser CLI is unavailable.

Done criteria met. Follow-ups: vendor column mapping, 15/30-minute chronological
dispatch, complete-year data, actual retrofit compatibility, tariff/cost evidence
and integration into a financially validated personalized recommendation.
