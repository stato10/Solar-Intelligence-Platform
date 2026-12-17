# ADR-0013: CAMS satellite irradiance as a second, commercially usable source for the loss split

**Status:** Proposed
**Date:** 2026-12-17
**Deciders:** Avraham

## Context
The loss split (ADR-0010, ADR-0011) needs the plane-of-array irradiance a site actually received on
a past day, to separate the weather's share of a shortfall from the equipment's. Today that comes
only from Open-Meteo (forecast API for recent days, archive before that). It works and is keyless,
but:

- Open-Meteo's free API is for **non-commercial use only**. Once the platform charges customers we
  would need a paid Open-Meteo plan.
- It is the only source. When it fails or leaves a daylight hour empty, the split is unavailable.
- Its values are a model blend; a satellite-derived reference is more accurate under clouds.

Free options reviewed (2026-12-17): Open-Meteo (current), Open-Meteo Satellite (same licence),
Copernicus CAMS solar radiation time-series, NASA POWER (daily, coarse, several days late).

CAMS facts that shape the design (ADS dataset `cams-solar-radiation-timeseries`, v4.6):
- Free for any use including commercial, under **CC-BY 4.0**: attribution is required.
- All-sky values from Meteosat cover Israel (Heliosat-4), history from 2004, **available up to
  yesterday** (day-1) since 2026-02.
- Access through the Atmosphere Data Store (ADS) retrieve API with a personal access token
  (`PRIVATE-TOKEN` header). The dataset licence must first be accepted once in the ADS web form.
- The API is a **job queue**: submit (`POST …/processes/cams-solar-radiation-timeseries/execution`),
  poll the job, read its result link, download a CSV from the ECMWF object store. Processing is
  "normally within a few minutes". **500 requests per user per day**; ECMWF asks for sequential,
  valid requests and may suspend accounts that flood it with invalid or parallel ones.
- Output: horizontal GHI, DHI, BHI and direct-normal BNI (Wh/m² per step), no plane-of-array value
  and no temperature or cloud cover.

## Decision
Add CAMS as a second irradiance source behind the period-weather provider interface, fetched in
the background and cached, with Open-Meteo staying primary for now:

1. **`CamsIrradianceService`** (integrations) talks to the ADS API: one job per site and local day
   (hourly, universal time, CSV, all-sky), polled with backoff, at most one job at a time, a daily
   budget below the ADS limit (default 400, `CAMS_DAILY_REQUEST_BUDGET`), results cached in memory
   per location, plane and day. The token is sent only to the ADS host; the result download is a
   presigned HTTPS URL (only `*.ecmwf.int` / `*.copernicus.eu`, at most 1 MB) and gets no token.
   Without `CAMS_ADS_API_KEY` the service is off. Requests are only sent inside the Meteosat field
   of view (|lat|, |lon| ≤ 65°) and for whole-hour time zones. A 401/403 (bad token, licence not
   accepted) turns CAMS off until restart; any other 4xx fails that day for 24 h, and three in a
   row turn CAMS off, because ECMWF suspends accounts that keep sending invalid requests. A day
   whose sunlit hours are not processed yet is asked again two hours later.
2. **Plane irradiance is computed by us.** A pure transposition (solar position + isotropic sky
   model with ground albedo 0.2) turns CAMS GHI/DHI/BNI into the same hourly GTI the Open-Meteo
   path already gives the daylight summary. Hours are re-labelled to the site's local time.
3. **Temperature and cloud cover still come from Open-Meteo.** The orchestrator
   (`PeriodWeatherOrchestratorService`) always asks Open-Meteo for the hours and then, depending on
   `PERIOD_IRRADIANCE_SOURCE`:
   - `open_meteo` (default): uses Open-Meteo's irradiance; only when a daylight hour lacks GTI does it
     use cached CAMS hours, and when none are cached it queues a CAMS job for the next dashboard load.
   - `cams` (for commercial use): uses cached CAMS irradiance whenever it covers the day and queues a
     job when it does not; until the job finishes, Open-Meteo's irradiance is the fallback.
   The dashboard never waits for a CAMS job.
4. **Attribution.** The loss breakdown carries `irradianceSource` (`open_meteo` | `cams`). When it
   is `cams`, the loss card shows "Irradiance: Copernicus Atmosphere Monitoring Service (CAMS)",
   as the CC-BY licence requires.

## Options Considered

### Option A: CAMS via ADS as a cached background second source (chosen)
| Dimension | Assessment |
| --- | --- |
| Complexity | Medium (async job protocol, transposition) |
| Cost | Free, commercial use allowed with attribution |
| Scalability | 500 requests/day per account: about 400 site-days per day |
| Team familiarity | New API |

**Pros:** commercially free, satellite quality, independent of Open-Meteo for irradiance.
**Cons:** minutes of latency, so only usable for the next load; temperature still from Open-Meteo.

### Option B: CAMS via the SoDa WPS endpoint (synchronous)
**Pros:** one synchronous GET with a CSV answer. **Cons:** a separate account keyed by e-mail,
historically 100 requests/day, not the access route Copernicus now points to. Avraham chose ADS.

### Option C: Open-Meteo Satellite API
**Pros:** synchronous, about two hours latency, same client code. **Cons:** same non-commercial
licence as today, so it does not solve the commercial question.

### Option D: NASA POWER
**Pros:** free, keyless. **Cons:** daily values, coarse grid, several days late: too weak for
yesterday's split. Kept as a possible later fallback.

## Trade-off Analysis
CAMS is the only reviewed source that is free for commercial use and good enough for a single
day's split. Its job-queue access rules it out of the request path, so we accept that the first
dashboard load for a day may use Open-Meteo (or show no split) and a later load uses CAMS. The
in-memory cache is lost on restart and is per replica; with one API instance and day-old data that
costs at most a few repeated jobs per day.

## Consequences
- Easier: switching to commercial use is a config change (`PERIOD_IRRADIANCE_SOURCE=cams`) for
  irradiance; the split survives an Open-Meteo irradiance gap.
- Harder: one more secret (`CAMS_ADS_API_KEY`) and two outbound hosts
  (`ads.atmosphere.copernicus.eu`, `object-store.os-api.cci2.ecmwf.int` for result files).
- Temperature (and cloud cover for the `causes` shares) still depend on Open-Meteo, so commercial use
  still needs a temperature source (TECH_DEBT X29).
- The cache is in memory (TECH_DEBT X30: persist per site and day once more sites connect).
- Revisit when: more than ~400 connected sites (batch several days per job or a second account), or
  when ECMWF changes the ADS limits.

## Action Items
1. [x] `CamsIrradianceService` + CSV parser + job protocol, unit tests on the documented format.
2. [x] Transposition (solar position, isotropic sky) with unit tests.
3. [x] `PeriodWeatherOrchestratorService` with both modes; tests.
4. [x] `irradianceSource` on the loss breakdown and the attribution line on the loss card.
5. [x] Avraham: ADS account, accept the dataset licence, token in the env (never in chat).
6. [x] First real call (2026-12-17, Petah Tikva, 16.12.2026): the request inputs above were accepted
       (`format: csv`), the job finished in about a minute, the result came from
       `object-store.os-api.cci2.ecmwf.int`, and the CSV header matched the parser (48 hours, no gap).
       On that cloudy day CAMS gave GHI 1.39 / GTI 1.52 kWh/m² (20°, south) against Open-Meteo
       archive GHI 1.81 / GTI 2.14: CAMS about 29 % lower on the plane.
7. [ ] Compare a few weeks of CAMS and Open-Meteo GTI against measured production once a site
       uploads to PVOutput, before choosing the default source.
