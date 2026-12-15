# ADR-0010: Weather error vs equipment correction now; forecast router and confidence bands next

**Status:** Proposed
**Date:** 2026-12-13
**Deciders:** Avraham

## Context
The brief of 1–7.12.2026 points to physics-informed forecasting (SAPE: spectral irradiance + I-V +
operational telemetry, 1–12 h horizon, −10.3 % RMSE / −10.9 % MAPE on four datasets). The same brief
rates this a *medium* signal: it has not been validated on Israeli climate, clouds and dust, and a home
site with partial telemetry should not expect the same gain. Its product conclusion: keep PVGIS and the
weather forecast as the baseline, and add a correction model on top.

Today `LossEngine` (`apps/api/src/engine/loss.engine.ts`) computes one gap, `expected − actual`, and
splits it proportionally across cloud, temperature and dust factors. That mixes two different things:

- **Weather error**: the forecast assumed different weather than what happened. Nobody can act on it;
  it measures forecast quality.
- **Equipment correction**: after adjusting for the weather that did happen, the system still made less
  (soiling, degradation, clipping, faults). This is what the owner can act on, and what a future
  correction model must learn.

## Decision
**Now (implemented with this ADR):** split the loss into `weatherErrorKwh = expected −
weatherAdjustedExpected` and `equipmentCorrectionKwh = weatherAdjustedExpected − actual`, where
`weatherAdjustedExpected = expected × cloud × temperature` factors (observed weather only, no
dust/soiling). The radiation factor is left out: today it is the current GHI over a fixed 1000 W/m²,
which is instantaneous (0 at night) and already contains the cloud attenuation, so it would
double-count clouds; a period clear-sky index replaces the cloud factor with the forecast router.
With factors ≤ 1 the weather error is never negative; the equipment correction is negative when the
system beats the weather-adjusted baseline. A negative weather error becomes possible once the
baseline is a weather *forecast* rather than a typical-year benchmark.
*Superseded in part by the ADR-0011 amendment (2026-12-14):* for a measured period the baseline is
now built from that period's plane-of-array irradiance and temperature, not the cloud factor, and the
weather error is negative on days sunnier than the typical day.

The split is reported only when it means something: with measured production (`mode = real`) and
observed weather for the same period as expected/actual. Without telemetry the "actual" is itself our
model, so its "equipment" part would only echo the model's own dust/soiling assumptions; without
observed weather the factors are fallbacks (weather is "observed" only when the provider returned both
temperature and cloud cover); a single current weather reading cannot explain a day's gap. In those
cases `attribution = { available: false, reason }` (`no_telemetry`, `weather_defaulted`,
`weather_not_period_matched`, `weather_unknown`).

**Status: dormant.** Today the dashboard passes no measured production (`engineContext.actualKwh` is not
set, so `mode` is never `real`) and only a current weather snapshot, so the split is computed but always
unavailable. It switches on when telemetry production is wired into the loss input and period weather
exists (forecast router, X7); both are tracked in the backlog (X7, X11). We chose an honest
"unavailable" over a low-confidence number that would mislabel weather as equipment loss.

The result carries the signed gap (`gapKwh`, `gapIls`). One clamped self-consumption ratio is used for
the totals and both parts, and each equipment part (kWh and money) is the rounded gap minus the rounded
weather part, so the parts add up exactly. Each part gets its own money value; the
equipment part is the actionable loss. The existing `totalLossKwh`, `totalMoneyLossIls` and `causes`
fields keep their meaning so the dashboard contract does not break; moving recommendations onto the
equipment part is a follow-up.

**Next (planned, not built):**
1. **Forecast router by horizon** behind one interface in the engine: persistence/nowcast for
   0–1 h (last telemetry × clear-sky ratio), weather model for 1–12 h, ensemble (PVGIS baseline +
   Open-Meteo/OpenWeather) for day-ahead. Selection is a pure function of horizon and available inputs,
   so it stays deterministic and golden-testable.
2. **Confidence bands** (P10/P50/P90) on every forecast, derived from the recorded error history of the
   chosen route per site and horizon (empirical quantiles); fall back to fixed bands per route until a
   site has 30 days of history.
3. **Correction model** trained on `equipmentCorrectionKwh` with module temperature, actual power,
   clear-sky index, clipping state and recent forecast error as features, run in shadow mode first
   (see `docs/forecast-shadow-experiment.md`) and promoted only after it beats the baseline on Israeli
   sites.
4. **C&I grid connection**: `connectionVoltage`, `connectionDistance`, `overheadOrUnderground`,
   `environmentalSensitivity`, `estimatedGridCAPEX`, `connectionLeadTime` on a C&I/utility project
   model (none exists yet), feeding `connectionCapex` and a start delay into Battery ROI. No effect on
   the residential roof calculator.

## Options Considered

### Split with a weather-adjusted baseline (chosen)
**Pros:** uses factors we already compute; deterministic; gives the correction model a clean target.
**Cons:** only as good as the factor models (the cloud factor is a simple exponential).

### Keep proportional attribution
**Pros:** no change. **Cons:** a cloudy day looks like a dirty panel; recommendations act on weather.

### Replace the forecast engine with a physics-informed model now
**Pros:** possible accuracy gain. **Cons:** unvalidated in Israel, needs I-V and module temperature that
home sites rarely report, and no error history yet to prove a gain. Rejected until shadow results exist.

## Consequences
- Easier: telling the owner what is actionable; measuring forecast quality per provider.
- Harder: two numbers to explain instead of one (the AI explanation must use both).
- Revisit when: 30+ days of telemetry per site exist (bands, router evaluation); Israeli validation of
  physics-informed models is published ("Watch").

## Action Items
1. [x] `LossEngine` returns `attribution { weatherErrorKwh, equipmentCorrectionKwh, … }` with money per
   part; unit tests.
2. [ ] Recommendations and the dashboard card use the equipment part (backlog X11). The card shows the split since 2026-12-15; recommendations and the AI input still pending.
3. [ ] Forecast router + P10/P50/P90 bands in the engine with golden fixtures (backlog X7, X8).
4. [ ] C&I connection fields and project model (backlog X9).
5. [ ] Correction model in shadow mode (backlog X10).
