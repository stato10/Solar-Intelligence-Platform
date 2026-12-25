# ADR-0019: One loss model for a typical day, and no prices of our own

**Status:** Proposed
**Date:** 2026-12-25
**Deciders:** Avraham

## Context
An outside audit (2026-12-25) found numbers that disagree between screens. Checking it turned up two causes:

- **A second loss model.** Without a measured day, the API estimated "actual" production as
  `expected × (current GHI / 1000) × exp(-0.04 × cloud%) × temperature × dust`. One hour's radiation was
  applied to a whole day, so the loss of the same 36.1 kWh system read 3.6 kWh at a clear noon, 33.7 kWh at
  50 % cloud and all 36.1 kWh at night. It also counted clouds twice (GHI and cloud cover) and once more on
  top of PVGIS, whose typical day already holds average clouds. The engine had its own, different estimate
  (dirt and heat), which every other number on the page uses.
- **A second money model.** The what-if simulator (web) and `FinancialEngine` (API) each held 400 / 15,000 /
  1,200 as costs, shown in any currency, and valued a battery at 30 % of the dirt and heat losses, so a
  battery was worth nothing on a cool day.

## Decision
1. Without a measured day, the loss is the engine's dirt and heat loss on the typical day:
   `expected × (soiling% + heat%) / 100`. `EstimatedProductionEngine` is removed. Clouds are only a cause on
   a measured day, from that day's plane irradiance (ADR-0011).
2. Heat uses the temperature while the panels produce: the mean of the site's local day, weighted by
   radiation. OpenWeather sends no radiation and starts at the current hour, so there it is the next 24
   hours weighted by the UV index. The current temperature is used only when neither is known.
3. The share of the use that can be shifted is a fixed 30 % in the engine. It was `0.3 + cloud% / 400` of the
   current hour, so the monthly saving nearly doubled under a passing cloud.
4. The simulator only adds gains worked out elsewhere: cleaning's share of the leakage and the engine's
   value of shifting loads. It holds no prices. `FinancialEngine` and the unused `simulations`,
   `estimation` and `debug` fields of the API answer are removed.
5. A battery needs a price quote and the home's consumption, so the simulator links to Upgrade Studio, which
   has a real calculation.

## Options Considered
- **Fix the weather model** with a clear-sky index over the day: right for a day-specific forecast (X7), but
  the card shows a typical day, where weather is not a loss.
- **Call Upgrade Studio's calculation from the dashboard:** needs yearly consumption, which most owners have
  not given; a guess would again look like a finding.

## Consequences
- The card agrees with the rest of the page and no longer changes with the hour, apart from the small effect
  of the current wind and rain on the engine's heat and dirt values (TECH_DEBT X67).
- Heat is still counted on top of PVGIS, which already includes typical temperature losses (X68).
- The dashboard no longer shows a battery figure or a payback time.
