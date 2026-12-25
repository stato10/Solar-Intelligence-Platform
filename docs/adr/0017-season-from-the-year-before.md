# ADR-0017: A drop is judged against the same season a year earlier

**Status:** Proposed
**Date:** 2026-12-24
**Deciders:** Avraham

## Context
The pattern rules (ADR-0012) compare a site with its own previous 90 days. Low winter sun behind a
tree or a roof, and seasonal error in the model, lower that level every year without any fault, and
nobody knew how many of the resulting alerts were real (X17). Each one is also emailed (ADR-0015).

We replayed three years (2022-2024) of 40 real home systems (NREL PVDAQ, California and Arizona) with
Open-Meteo weather and rain. On many sites the same shape returns every year: one makes 0.93 of the
model in April and 0.65 in December, in all three years. An alert counts as **supported** when the site
fell at least 5 % more than in the same weeks of a year the rule did not see, or when the first rain
after it lifted the level by at least 5 % (dirt). Ordinary days pass this test 26 % of the time by
chance. About one in three gradual-decline alerts passed, so the rule was barely better than chance.

## Decision
1. **Season from last year.** The expected level is the normal level times how the site moved a year
   earlier: its median within 10 days of the same date, divided by its level in the same calibration
   window then. All alert kinds and the expected kWh use it.
2. **It can only explain a drop, by 20 % at most.** Never above 1, so a good season last year does not
   create an alert; never below 0.8, so a fault last year cannot hide a deep one now. When the normal
   level comes from a few recent days it already holds the season, so none is added.
3. **No gradual-decline alert in a site's first year.** Without last year's days it cannot be told from
   the season. The other rules still run, so slow dirt is reported once it costs 10 %.
4. **A clearer decline:** 8 % over 30 days (was 5 %) and a level under 95 % of normal (was 97.5 %).
5. **One problem, one alert.** While the season is known, an open persistent or decline alert stays until
   the level is back at its closing limit (95 % and 97.5 %), instead of closing and opening again around
   the opening one.

The stored daily rows are enough: no migration and no new data source. An open alert keeps the
season as seen from the day it opened, like its reference level.

## Results
Limits were chosen on the first 20 systems; the other 20 only checked them. Averages of 2023 and 2024,
per site and year (`apps/api/tests/backtest/production-alert-backtest.ts`).

| | First 20 | Other 20 (check) |
| --- | --- | --- |
| Gradual-decline alerts, before | 3.4, 34 % supported | 4.7, 35 % supported |
| **Gradual-decline alerts, last year known** | **0.6, 62 % supported** | **1.0, 34 % supported** |
| All alerts, before | 4.4, 37 % supported | 6.6, 41 % supported |
| **All alerts, last year known** | **1.8, 63 % supported** | **3.4, 52 % supported** |
| All alerts, first year of a site | 1.9, 53 % supported | 3.4, 54 % supported |
| Planted 12 % ramp found in 45 days, before | 89 %, 16 days | 85 %, 16 days |
| Planted 12 % ramp, last year known | 85 %, 23 days | 78 %, 23 days |
| Planted 12 % ramp, first year | 71 %, 26 days | 71 %, 22 days |
| Planted 15 % step, before / last year known | 92 % / 90 % | 89 % / 88 % |

So there are half as many alerts, and unsupported ones fell from about 3.4 to 1.2 per site and year. On
the check systems the declines that remain are rarer, not more accurate. Days with an open alert fell
from about 21 % to 8 % once last year is known.

## Options Considered
| Option | Pros | Cons |
| --- | --- | --- |
| **The site's own last year (chosen)** | Knows this roof's shade and model error; no new data | Works from the second year; last year's dirt counts as season |
| Only raise the limits | Works from day one | In the first year decline alerts stayed at 27-50 % support |
| Seasonal shape shared by all sites | Works from day one | Shade is different on every roof |
| Close or explain alerts by rain | Direct evidence of dirt | Known only after the rain; needs another weather field |

## Consequences
- Fewer emails, and about half of the alerts still lack support. "Suspected" in the texts stays right.
- A fault repaired last year can hide one in the same weeks this year: at worst a lasting drop must
  exceed 28 % instead of 10 % to be reported (X60).
- Dirt that comes back every dry season is partly taken for the season. Cleaning advice from the last
  cleaning date is separate and unaffected.
- Slow dirt is found about a week later, and in the first year about a quarter of the cases are missed
  for 45 days.
- Correcting the system's details starts a new history, so the season is unknown again for a year (X60).
- "Supported" is a noisy test, not ground truth, and no Israeli system is in the data.

## Action Items
1. [x] Season, limits, tests and backtest.
2. [ ] X60: keep the season when details change; use more than one earlier year.
