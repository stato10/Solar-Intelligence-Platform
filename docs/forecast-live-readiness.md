# Task 9.7 — Live trial readiness

Status: blocked on a verified ongoing measurement source; trial not started.
Source review: 2026-09-13.

## Goal

Collect genuine pre-target forecasts and ongoing measured energy for the same
documented site, then evaluate common hours over a 30-day trial.

## Scope and constraints

This pass reviews public source suitability and records the launch gates.
Existing local archive, deterministic evaluator and privacy boundaries remain.
No accounts, external messages, project uploads, subscriptions or scheduled jobs
were created. No coordinates are invented for the anonymous historical household.
The historical 744-hour sample remains valid for its documented purpose.

## Inputs and source review

| Source | Verified publisher statement | Decision for this trial |
| --- | --- | --- |
| [NIST PV testbeds](https://www.nist.gov/el/beed/heat-transfer-alternative-energy-systems/photovoltaic-testbeds) | Public one-minute averages listed for 2015 and 2016; the page was updated in January 2026. | Useful historical measurements. Page update date does not establish recent measurements. No current feed verified. |
| [Sheffield PV_Live](https://www.solar.sheffield.ac.uk/api/) and [API guide](https://api.solar.sheffield.ac.uk/pvlive/gdocs) | Near-real-time generation estimates for national and regional aggregates. | Does not satisfy the individual measured-site contract. Do not pass estimates off as household meter readings or assign one representative coordinate. |
| [PVDAQ developer notice](https://developer.nlr.gov/docs/solar/pvdaq-v3/) | V3 APIs are decommissioned; users are directed to the data map and programmatic archive access. | Do not implement a collector against retired endpoints. A current measured stream has not been verified. |
| [PVOutput API specification](https://www.pvoutput.org/help/api_specification.html) | All API services require an API key and system ID. | Conditional candidate after authorized access and suitable site selection; not an anonymous API source. |

This is a bounded review of four sources, not proof that no suitable open feed
exists. The existing Ausgrid snapshot has no verified ongoing feed or precise
household coordinates, so forecasts for September 2026 cannot be scored against
its July 2012 readings.

## Deliverables and launch gates

The current CLI is ready to initialize a separate archive, capture Open-Meteo,
import normalized readings and report coverage. Before starting collection:

1. Verify a source's latest actual timestamp and enough complete intervals to
   establish that readings are ongoing, with documented reuse/access conditions.
2. Verify site identity, installed capacity and actual location without household
   re-identification. Record units, timezone, interval start/end semantics and
   measured/estimated/missing quality flags.
3. Download only necessary public data or use explicitly authorized credentials
   kept locally. Never place credentials in tracked files or reports.
4. Freeze a new experiment config for this site. Capture a live forecast and
   verify normalized future targets plus the raw response in the archive.
5. Import one elapsed day of measured readings and audit quality and coverage.
6. Arrange recurring collection explicitly, then accumulate 30 elapsed days.
   None is currently running. Observation availability cannot be accelerated.
7. Add WeatherNext only after access and its normalizer are verified; until then
   an Open-Meteo-only run is a single-provider trial, not a provider comparison.

No new user-owned panel installation is inherently required: an appropriately
licensed public research-site feed could satisfy these gates. PVOutput credentials
alone would not demonstrate that a selected site's data meet them.

## Report, validation and audit

Created this readiness report; updated TODO 9.7 and the operator runbook.
Reviewed primary source documentation and the existing ingestion/capture boundary.
No runtime code, calculations, API payloads or database schemas changed; runtime
tests were not rerun for this documentation-only pass. The previous verified
historical pipeline remains intact. Git whitespace validation passed.

## Done when

Task 9.7 remains incomplete until live source acceptance, actual collection and
common-cohort results are demonstrated. The immediate blocker is a verified
ongoing site measurement feed with usable metadata/access, followed by provider
access and elapsed collection time. No forecast accuracy result is claimed here.
