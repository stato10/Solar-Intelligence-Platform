# ADR-0020: Expected production from CAMS when PVGIS does not answer

**Status:** Proposed
**Date:** 2026-12-25
**Deciders:** Avraham

## Context
The expected production of a typical day comes from PVGIS, and every loss, saving and score is built on it.
In December 2026 PVGIS went down for days. Our second PVGIS address is on the same server, so it went down
too, and the app fell back to `size × 4.2 h × (1 − loss)`: the same number in Eilat and in Oslo, for any
tilt or direction. For a 20° south roof in Petah Tikva that is about 20 % below what the satellite data gives
(3.6 against 4.5 kWh per kW and day, both after 14 % losses).

CAMS (ADR-0013) is already connected, free for commercial use, and has hourly sun since 2004. One request
for three years took about 75 seconds.

## Decision
The expected day comes from the first of these that has it (`SolarIngestionService`):

1. **PVGIS.** For an owner's site its answer is stored (`SiteExpectedProduction`) and used for 30 days, so PVGIS
   is no longer asked on every refresh.
2. **PVGIS' older answer**, however old, while location, size, losses and panel direction are unchanged. It is a
   long-term average and hardly ages.
3. **CAMS typical day.** The last three full years of hourly sun (CAMS) and air temperature and wind
   (Open-Meteo archive) become one average per month and UTC hour, stored per 0.05° map cell (`SolarClimate`).
   From it the output is calculated on the server for any size and direction, so an edit needs no new request.
4. **The rough estimate**, marked as rough on the screen, until the CAMS job is done.

**The calculation** (`pv-yield.ts`) uses the published steps PVGIS documents: light on the panel, reflection at the
glass (Martin-Ruiz), panel temperature (Faiman), power at that light and temperature (Huld, PVGIS 5 values for
crystalline silicon), then the owner's system losses. A figure therefore means the same from either source. Averaging
first costs little: for six panel directions in Petah Tikva it differs from the hour-by-hour sum by 0.4 to 1.0 %.

**Limits on use.** Only for sites whose owner was checked: an anonymous request neither reads the store nor starts a
CAMS job. Never with `SOLAR_PROVIDER_MODE=mock`. A CAMS-based figure counts as modelled, so the loss split of a
measured day works with it. The source is `CAMS_<first year>_<last year>`, and screens show the Copernicus credit.

## Options Considered
- **Open-Meteo Satellite:** the same satellite data as PVGIS 5.3 and faster, but the free service is not for
  commercial use.
- **PVWatts (NLR):** ready-made production figures. Its coverage of Israel could not be verified.
- **Forecast.Solar:** built on PVGIS, so it fails with it.
- **Only store PVGIS' answers:** does nothing for a new site.

## Consequences
- A PVGIS outage no longer changes the numbers of a site it has answered for once.
- A new site during an outage shows the rough figure for a minute or two. It is replaced on the next load.
- Without `CAMS_ADS_API_KEY`, or outside Meteosat's view, step 3 is skipped.
- Air temperature still comes from Open-Meteo, so commercial use still needs another source (TECH_DEBT X30).
- Not checked against real Israeli systems yet, nor against PVGIS for the same roof, which was down (TECH_DEBT X73).
- All locations share one CAMS budget of 400 requests a day (TECH_DEBT X74).
