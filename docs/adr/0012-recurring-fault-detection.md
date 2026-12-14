# ADR-0012: Recurring-fault detection on clear days with per-site calibration

**Status:** Proposed
**Date:** 2026-12-14
**Deciders:** Avraham

## Context
ADR-0011 gives a daily split of the expected-vs-actual gap into a weather part and an equipment
part, with a baseline from that day's plane-of-array irradiance. We ran it on real production: three
NREL PVDAQ home systems in climates like Israel's (Tucson AZ 10092, Oakhurst CA 10014, Fresno CA
10079), a full year (2024) each, with Open-Meteo archive weather:
- a single day's equipment part has 10-16 % noise, and the worst days are cloudy ones, where the
  reanalysis irradiance itself is off;
- each system sits at its own steady level against the model (-10 % to +10 %: real capacity,
  inverter, losses differ from the defaults);
- real patterns show up over weeks, e.g. Fresno loses performance steadily from July to October and
  recovers in November, which looks like dry-season soiling washed off by the first rain.

So a single day's equipment part is not an alert. Avraham asked for detection of recurring faults.

## Decision
A pure, deterministic detector (`apps/api/src/engine/recurring-fault.engine.ts`) over a site's daily
`LossDay { date, actualKwh, baselineKwh, cloudCoverPercent }`. "Now" is the last day in the input.
1. **Clear days only:** radiation-weighted daylight cloud cover below 30 %.
2. **Per-site calibration:** performance = actual / baseline; the site's normal level is the median
   performance of clear days in the 90 days before the last 14, ignoring days below half of it
   (outages). At least 10 such days, otherwise `insufficient_history`. Levels are performance
   divided by that normal level.
3. **Three patterns:**
   - `repeated_outages`: at least 2 clear days below 50 % of normal in the last 30 days (inverter
     trips, breaker, grid cut-offs);
   - `persistent_underperformance`: median level of the last 14 days' clear days (at least 4,
     outages excluded) below 90 % (a string down, a failed optimizer, new shading);
   - `gradual_decline`: Theil-Sen slope over the last 30 days' clear days (at least 8) losing at
     least 5 % over the window, while the current level is also below 97.5 % of normal (soiling,
     degradation). Without that last condition, seasonal drift of the model raised alarms.
4. Each finding carries `since`, `lossShare` (against the site's normal level) and `evidenceDays`.

Validation (`apps/api/tests/backtest/pvdaq-fault-backtest.ts`, real 2024 data, faults planted every
30 days into copies of it): 15 % step drops found 22/22 (median 3-5 days), 12 % ramps over 30 days
found 21/22 (median 10-13 days), three clear-day outages found 22/22 (median 4-6 days). On the
unplanted data the detector alarmed on 6-14 % of days, all `gradual_decline`, clustered in Fresno
July-September (the soiling-like pattern above), Tucson October-December and Oakhurst May. We have no
ground truth for those, so they are either real or the model's seasonal error; the persistent and
outage rules raised no alarm on real data.

## Options Considered
| Option | Pros | Cons |
| --- | --- | --- |
| **Clear-day, per-site calibrated patterns (chosen)** | Uses only days where the weather data is trustworthy; adapts to each system's real level; explainable | Needs ~4 weeks of history; a fault present from day one is part of the calibration |
| Alert on one day's equipment part above a threshold | Immediate | 10-16 % daily noise; cloudy days dominate the false alarms |
| Fit a correction model per site (X10) | Could use every day | Needs months of data and training; harder to explain; later |

## Consequences
- Phase A (this ADR's PR): the detector, tests and the backtest. Nothing is stored or shown yet.
- Phase B (X16): store each site's daily split (a table with a migration), backfill the days the
  telemetry covers, run the detector after sync, expose findings on an owner-scoped route and in the
  dashboard and recommendations (X11).
- A fault present since installation is calibrated in as normal. A year of history would allow a
  seasonal profile per site instead of the 90-day window (X17).

## Action Items
1. [x] Detector + unit tests.
2. [x] PVDAQ backtest with planted faults.
3. [ ] X16: persist daily splits, backfill, owner-scoped route, dashboard alerts.
4. [ ] X17: seasonal per-site profile after a year of history; revisit the decline rule.
