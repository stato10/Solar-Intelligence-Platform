# ADR-0014: Stored daily performance and one production alert per site

**Status:** Proposed
**Date:** 2026-12-22
**Deciders:** Avraham

## Context
Avraham wants the platform to say when a system makes less than it should, with the figures an owner
acts on: expected and produced energy, the drop in percent, the energy and money lost per day, the
possible monthly loss, and what to check. The pieces existed but were not connected: the loss split
measures yesterday (ADR-0011) and the recurring-fault detector needs weeks of daily values (ADR-0012),
which nobody stored (X16). The dashboard's own "actual" is a model unless an inverter is connected, so
it cannot raise an alert.

## Decision
1. **Store measured days.** `SiteDayPerformance` holds one row per site and local day with real
   telemetry and observed weather: produced kWh, weather-adjusted expected kWh, cloud cover. No row
   means "not measured"; nothing is estimated into it. `SiteDailySummary` stays as is (modelled values).
   `modelKey` records the location, system and inverter source a row was computed for; when the owner
   corrects them, old rows are ignored and recomputed.
2. **Evaluate in the background.** A scheduler runs five minutes after each telemetry tick for every
   active, non-mock connection: record yesterday (again, for late uploads), fill missing days from
   stored readings (ten per site and run, 200 a day for all sites), then assess. Only the current
   vendor's readings count, so simulated ones never do. It does not depend on anyone opening the app.
3. **Expected production is the weather-adjusted baseline times the site's normal level**
   (calibration, ADR-0012). A cloudy day is not a drop, and a system that always runs 10 % under the
   model is not faulty.
4. **Two stages.** The detector's patterns (outages, persistent, gradual decline) win. Otherwise the
   latest two clear days in a row, both within 14 days, open an early warning when each is at least
   15 % below normal, or 20 % while the site has too little history for a calibrated level (then the
   median of its earlier clear days stands in). With fewer than three of those, or a median under half
   the model (an outage, or a wrong system size), it is not judged yet
   (`learning`), except that a system that makes nothing on two clear days is reported. The owner is told it is an early warning.
   After one low clear day the app says it is being checked (`checking`), without an alert or email.
   The first version alerted on one clear day; the backtest below ruled that out. The stored kind
   keeps its first name, `single_day_drop`.
5. **The last complete day, not today.** A day in progress has no final production or weather.
6. **One open alert per site,** updated in place as an early warning becomes a pattern. `openKey` (the
   site id while open, null after) is unique, so the database enforces it. The alert keeps the normal
   level it opened with, so a long fault does not become the new normal.
7. **Recovery.** A pattern closes after healthy clear days in a row (2; for
   outages, which come and go, 5 days of running at all). With no clear day in the last week the alert is left as it is.
8. **Missing data is not a drop.** A day counts as measured only when the time without readings holds at
   most 5 % of its energy, estimated with a half-sine day between sunrise and sunset (its first and
   last twelfth left out). Several short holes add up, and nights never make up for daylight. 5 % because the rules
   act on drops from that size. The loss card uses the same rule. Reported zeros do count.
9. **Money is computed on read** from the current tariff with the loss card's self-consumption share
   (metered or estimated; ADR-0016). No tariff, no money. The monthly figure is the daily loss x 30, or x the outage days
   when the system runs in between.
10. **The API returns codes and numbers;** the web holds all wording, so it can be translated.

## Options Considered
| Option | Pros | Cons |
| --- | --- | --- |
| **Stored days + background evaluation (chosen)** | Works with the app closed; gives the detector history; base for push and monthly sums | Two tables and a scheduler |
| Compute on dashboard load | No schema change | No history, no pattern, no alert unless someone looks |
| Alert only on detector patterns | Fewest false alarms | About a week's delay, and nothing in the first month |
| Alert on today's running total | Same-day | Compares a partial day with a forecast; false alarms every cloudy morning |

## Backtest of the early warning (2026-12-24)
Real 2024 production of 40 home systems (NREL PVDAQ, Mediterranean and hot climates) with Open-Meteo
weather, replayed day by day. The first 20 systems were picked before any result; the other 20 were
used only to check the choice. "Opened" is early warnings per site and year; no fault is known in
this data. Delay is the median days until any alert after an 18 % drop was planted.

| Rule | Opened, first 20 | Opened, other 20 | Delay |
| --- | --- | --- | --- |
| 1 clear day, 15 % (first version) | 4.1 | 4.6 | 1 day |
| 1 clear day, 25 % | 1.6 | 2.3 | 4 to 6 days |
| 2 clear days, 15 % | 0.5 | 0.9 | 2 days |
| **2 clear days, 15 %, never against the model alone (chosen)** | **0.3** | **0.9** | **2 days** |
| 3 clear days, 15 % | 0.2 | 0.3 | 3 days |

Most one-day alerts were back to normal on the next clear day, and many fell on the same dates at
different sites, which points to weather the model missed. Some were 60 % deep, so a higher limit does
not remove them. A full shutdown is also reported a day later, at a median of 2 days.

Not covered: Israeli systems, and the rule about holes in the readings (the data is daily totals).

## Consequences
- The detector's patterns are now the main source of alerts: 3 to 6 opened per site and year in the
  same backtest, mostly `gradual_decline`. Most were the season, not a fault, so all rules now compare
  with the year before ([ADR-0017](0017-season-from-the-year-before.md)).
- The causes (dirt, shade, inverter) are suggestions from the pattern's shape, not a diagnosis.
- "x 30" is the loss of a clear day, so a cloudy month loses less. The card says "possible".
- A fault present since installation is part of the normal level and stays invisible (ADR-0012).
- The dashboard hero is modelled; a measured alert overrules it when it would say the system is fine.
- With several API replicas each evaluates every site (M6). The result is the same, only repeated work.
- Alerts leave the app by email (ADR-0015); browser push is separate work (X36).

## Action Items
1. [x] Tables, evaluation, owner-scoped route, dashboard block, alert card.
2. [x] X35: backtest the early warning on real production.
3. [x] Deliver alerts outside the app by email (ADR-0015). Browser push: X36.
