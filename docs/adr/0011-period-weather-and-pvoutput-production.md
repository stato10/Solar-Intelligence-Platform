# ADR-0011: Period weather from Open-Meteo and measured production from PVOutput for the loss split

**Status:** Proposed
**Date:** 2026-12-14
**Deciders:** Avraham

## Context
ADR-0010 split the expected-vs-actual gap into a weather error and an equipment correction, but the
split is dormant: the dashboard has no measured production (`mode` is never `real`) and only one
current weather reading, which cannot explain a whole day's gap. Avraham wants to check the split
against real data before a site connects its inverter, and to use PVOutput.org.

What we have and what we lack:
- **Weather.** The Open-Meteo forecast API (already a provider) returns hourly cloud cover,
  temperature and shortwave radiation for any day in roughly the last three months when called with
  `start_date`/`end_date`. Older days come from the Open-Meteo historical (archive) API, which lags
  real time by about five days. Both are free and keyless.
- **Production.** The telemetry layer (`InverterConnection`, `TelemetryReading`, vendor connectors)
  imports SolarEdge readings with an encrypted per-site key. Many home systems that do not use
  SolarEdge, or whose owners will not share an inverter key, already upload to PVOutput.org. The
  PVOutput API returns one day of 5-minute status per request (`getstatus.jsp`, `h=1`), with
  cumulative energy in Wh, in the system's local time. A free account gets 60 requests per hour
  (300 with a donation). Requests carry the owner's key and system id in headers.

## Decision
1. **PVOutput is a telemetry vendor.** Add `pvoutput` to `InverterVendor` and a `PvOutputConnector`
   behind the existing `InverterConnector` interface. The owner gives their own PVOutput API key
   (stored encrypted, never returned, like SolarEdge) and system id. The connector turns cumulative
   daily energy into interval readings (negative steps and resets are dropped, not guessed) and
   converts local time with the site's time zone, which the telemetry service now passes to every
   connector. One request per local day; the existing 7-day backfill costs 8 requests.
2. **Period weather comes from Open-Meteo by date.** A `PeriodWeatherProvider` fetches the hourly
   series for one local day (forecast host for the last 90 days, archive host before that) with
   timeouts and no fallback values: a missing hour is missing. A pure function reduces the daylight
   hours to the inputs the loss model already uses: radiation-weighted mean cloud cover and the
   daylight maximum temperature. Fewer than 6 valid daylight hours means no period weather.
3. **The split is evaluated for the last complete local day.** When a site has an active
   connection that synced after that day ended and has readings in it, the dashboard sends
   `engineContext.lossPeriod = { date, actualKwh, cloudCoverPercent, maxTemperature }`. The loss
   engine then runs in `real` mode with `weather = { source: "observed", basis: "period" }` and the
   same benchmark day (`expectedProductionKwh`) as the rest of the dashboard. Without that context
   the behaviour is unchanged (split unavailable).
4. **Backtest before connecting a site.** A script in `apps/api/tests/backtest/` runs the same pure
   functions over public data (a PVOutput system the account can read, or NREL PVDAQ) plus
   Open-Meteo history, and reports per day: expected, actual, weather error, equipment correction.
   It checks the method, not the owner's system. It needs network access and the PVOutput key, so it
   is not part of CI.

## Options Considered
| Option | Pros | Cons |
| --- | --- | --- |
| **PVOutput as a telemetry vendor (chosen)** | Reuses encryption, sync, storage and ownership; owner-scoped key | Rate limit; data quality depends on the owner's uploads |
| Platform-wide PVOutput key reading other systems | One key | Reading others' systems needs a donation tier; the data is not the owner's |
| Weather from the dashboard's current snapshot | No new calls | Cannot describe a past day (ADR-0010) |
| Open-Meteo archive only | One host | About five days late; yesterday would be missing |

## Consequences
- The split becomes available for sites with SolarEdge or PVOutput telemetry, for yesterday.
- One extra Open-Meteo call per dashboard build for connected sites (cacheable per site and day).
- PVOutput's 60 requests/hour limits a free account to a few sites per key; each owner brings their
  own key, so the limit is per owner. PVOutput keeps detailed status history for a limited number of
  days on free accounts; the 7-day backfill stays inside it, older days are skipped, not invented.
- New outbound host in production: `archive-api.open-meteo.com` (only for days older than 90 days,
  i.e. backtests); `pvoutput.org` for connected sites.

## Action Items
1. [ ] Migration: `pvoutput` in `InverterVendor`.
2. [ ] `PvOutputConnector` + unit tests on the documented response format.
3. [ ] `PeriodWeatherProvider` + daylight summary function + unit tests.
4. [ ] `lossPeriod` in the dashboard context and the evaluator; tests.
5. [ ] Backtest script; run it in an environment that can reach the hosts.
6. [ ] Revisit when: X7 (forecast router) gives a day-specific expected value instead of the benchmark day.
