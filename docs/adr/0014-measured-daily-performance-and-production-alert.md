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
   latest clear day alone opens a `single_day_drop` when it is at least 15 % below normal, or 20 %
   while the site has too little history for a calibrated level (then the median of its first clear
   days, or the model, stands in). The owner is told it is one day so far.
5. **The last complete day, not today.** A day in progress has no final production or weather.
6. **One open alert per site,** updated in place as a one-day drop becomes a pattern. `openKey` (the
   site id while open, null after) is unique, so the database enforces it. The alert keeps the normal
   level it opened with, so a long fault does not become the new normal.
7. **Recovery.** A pattern closes after healthy clear days in a row (2; for
   outages, which come and go, 5 days of running at all). With no clear day in the last week the alert is left as it is.
8. **Missing data is not a drop.** A day counts as measured only when the time without readings holds at
   most 5 % of its energy, estimated with a half-sine day between sunrise and sunset (its first and
   last twelfth left out). Several short holes add up, and nights never make up for daylight. 5 % because the rules
   act on drops from that size. The loss card uses the same rule. Reported zeros do count.
9. **Money is computed on read** from the current tariff with the loss card's self-consumption share
   (the owner's, or 40 %; ADR-0016). No tariff, no money. The monthly figure is the daily loss x 30, or x the outage days
   when the system runs in between.
10. **The API returns codes and numbers;** the web holds all wording, so it can be translated.

## Options Considered
| Option | Pros | Cons |
| --- | --- | --- |
| **Stored days + background evaluation (chosen)** | Works with the app closed; gives the detector history; base for push and monthly sums | Two tables and a scheduler |
| Compute on dashboard load | No schema change | No history, no pattern, no alert unless someone looks |
| Alert only on detector patterns | Fewest false alarms | About a week's delay, and nothing in the first month |
| Alert on today's running total | Same-day | Compares a partial day with a forecast; false alarms every cloudy morning |

## Consequences
- The 15 % and 20 % one-day limits come from the noise measured in ADR-0012, not from a backtest of
  this rule. The backtest script now reports the rule's false alarms; run it and adjust (X35).
- The causes (dirt, shade, inverter) are suggestions from the pattern's shape, not a diagnosis.
- "x 30" is the loss of a clear day, so a cloudy month loses less. The card says "possible".
- A fault present since installation is part of the normal level and stays invisible (ADR-0012).
- The dashboard hero is modelled; a measured alert overrules it when it would say the system is fine.
- With several API replicas each evaluates every site (M6). The result is the same, only repeated work.
- Alerts leave the app by email (ADR-0015); browser push is separate work (X36).

## Action Items
1. [x] Tables, evaluation, owner-scoped route, dashboard block, alert card.
2. [ ] X35: backtest the one-day rule on real production.
3. [x] Deliver alerts outside the app by email (ADR-0015). Browser push: X36.
