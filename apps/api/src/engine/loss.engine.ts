import { Injectable } from "@nestjs/common";
import { CalculationMode, SystemTariff } from "./calculation-mode";

export interface LossEvaluationInput {
  mode: CalculationMode;
  expectedKwh: number;
  actualKwh: number; // For "estimated" mode, this is the pseudo-actual KWH
  selfConsumptionRatio: number;
  tariff: SystemTariff;
  factors: {
    radiation: number;
    cloud: number;
    temperature: number;
    dust: number;
    soiling: number;
  };
  /** Where the weather factors came from. Missing = defaulted, current snapshot. */
  weather?: WeatherBasis;
  /**
   * Expected production under the measured period's irradiance and
   * temperature (weatherAdjustedDayKwh). Required for the split.
   */
  weatherAdjustedExpectedKwh?: number;
}

/**
 * source: "defaulted" = a fallback clear/average day (no provider value),
 * which must not be read as an observation.
 * basis: "period" = the factors describe the same period as expected/actual;
 * "current_snapshot" = one reading at fetch time (what the dashboard has today).
 */
export interface WeatherBasis {
  source: "observed" | "defaulted";
  basis: "period" | "current_snapshot";
}

export type ConfidenceLevel = "low" | "medium" | "high";

export interface LossBreakdown {
  mode: CalculationMode;
  totalLossKwh: number;
  totalMoneyLossIls: number;
  selfConsumptionLossIls: number;
  exportLossIls: number;
  /** How well the size of the loss is known (see lossConfidence). */
  confidence: ConfidenceLevel;
  confidenceScore: number;
  /** How well its causes are known; a measured loss can still have an unclear cause. */
  causeConfidence: ConfidenceLevel;
  causes: {
    /** Measured days: what the weather does not explain (dirt, shading or a fault). */
    equipment?: number;
    /** Estimated only, and 0 when dirt is not estimated. */
    dust?: number;
    temperature?: number;
    clouds?: number;
  };
  attribution: LossAttribution | LossAttributionUnavailable;
  /**
   * Site-local day (YYYY-MM-DD) the values describe when they come from a
   * measured day (ADR-0011). Without it, every kWh/money value is one typical
   * day of the benchmark, not a month.
   */
  periodDate?: string;
  /**
   * Source of the measured day's irradiance (ADR-0013). "cams" must be shown
   * with the Copernicus attribution (CC-BY licence).
   */
  irradianceSource?: "open_meteo" | "cams";
}

/** Returned instead of a split when it would not be meaningful. */
export interface LossAttributionUnavailable {
  available: false;
  /**
   * no_telemetry: actual production is itself a model, so the "equipment"
   * part would only be the model's own dust/soiling/night assumptions.
   * weather_defaulted: no weather was observed. weather_not_period_matched:
   * the weather is a single current reading while expected/actual cover a
   * period, so it cannot explain that period's gap (needs X7).
   * weather_unknown: no weather-adjusted baseline (no plane irradiance).
   */
  reason: "no_telemetry" | "weather_defaulted" | "weather_not_period_matched" | "weather_unknown";
}

/**
 * The expected-vs-actual gap split in two (ADR-0010). Only for measured
 * production with observed weather for the same period.
 * - weatherError = expected - weatherAdjustedExpected: what the weather that
 *   happened explains. Not actionable; a measure of forecast quality.
 * - equipmentCorrection = weatherAdjustedExpected - actual: what is left
 *   (soiling, dust, degradation, clipping, faults). The actionable part.
 *
 * The baseline is what the system should have produced under the period's
 * measured plane-of-array irradiance and temperature, with the same system
 * model as the typical-day expectation (ADR-0011 amendment). The cloud-cover
 * factor is not used: the backtest showed exp(-0.04 x cloud%) far too
 * pessimistic (a 96 % cloud day still gave 86 % of a clear day), which
 * pushed weather into the equipment part.
 *
 * Weather basis: only period weather is accepted. The dashboard has a single
 * current snapshot today, so the split stays unavailable there until period
 * weather (X7) and measured production are wired (ADR-0010).
 *
 * Signs: gapKwh/gapIls are expected - actual (negative when the system beat
 * expectations). weatherError is negative on a day sunnier than the typical
 * day; equipmentCorrection is negative when the system beat the
 * weather-adjusted baseline. weatherError + equipmentCorrection = gap
 * exactly, in kWh and ILS.
 */
export interface LossAttribution {
  available: true;
  method: "weather-adjusted-baseline";
  weatherBasis: "period";
  weatherAdjustedExpectedKwh: number;
  gapKwh: number;
  gapIls: number;
  weatherErrorKwh: number;
  equipmentCorrectionKwh: number;
  weatherErrorIls: number;
  equipmentCorrectionIls: number;
}

const round2 = (value: number) => Math.round(value * 100) / 100;
const round3 = (value: number) => Math.round(value * 1000) / 1000;
const clampUnit = (value: number) => Math.min(Math.max(value, 0), 1);

/** Self-consumption share used for every money value of one breakdown. */
export function clampRatio(ratio: number): number {
  return Number.isFinite(ratio) ? clampUnit(ratio) : 0;
}

/**
 * Percent of production used on site when nothing is known about the site: no
 * meter, no figure from the owner and no home to estimate from (ADR-0016).
 */
export const DEFAULT_SELF_USE_PERCENT = 40;

/** The owner's share as a 0-1 ratio, or the default one. 0 is a real answer. */
export function selfUseRatio(percent: number | null | undefined): number {
  return clampRatio((percent ?? DEFAULT_SELF_USE_PERCENT) / 100);
}

/** Where the share comes from, best first. Screens say when it is not measured. */
export type SelfUseSource = "measured" | "owner" | "estimated" | "default";

/** The share behind a money value. */
export interface SelfUse {
  selfUsePercent: number;
  selfUseSource: SelfUseSource;
}

/** The owner's figure, or the default share. */
export function selfUseBasis(percent: number | null | undefined): SelfUse {
  return typeof percent === "number"
    ? { selfUsePercent: percent, selfUseSource: "owner" }
    : { selfUsePercent: DEFAULT_SELF_USE_PERCENT, selfUseSource: "default" };
}

/** Signed money value of a kWh gap, with the same tariff blend as the totals. */
export function gapMoney(kwh: number, ratio: number, tariff: Pick<SystemTariff, "importRate" | "exportRate">): number {
  return kwh * ratio * tariff.importRate + kwh * (1 - ratio) * tariff.exportRate;
}

/**
 * Pure split of expected-vs-actual into weather error and equipment
 * correction. `ratio` must already be clamped (see clampRatio).
 */
export function attributeLoss(
  input: Pick<LossEvaluationInput, "mode" | "expectedKwh" | "actualKwh" | "tariff" | "weather" | "weatherAdjustedExpectedKwh">,
  ratio: number
): LossAttribution | LossAttributionUnavailable {
  if (input.mode !== "real") return { available: false, reason: "no_telemetry" };
  if (input.weather?.source !== "observed") return { available: false, reason: "weather_defaulted" };
  if (input.weather.basis !== "period") return { available: false, reason: "weather_not_period_matched" };
  const weatherAdjusted = input.weatherAdjustedExpectedKwh;
  if (typeof weatherAdjusted !== "number" || !Number.isFinite(weatherAdjusted) || weatherAdjusted < 0) {
    return { available: false, reason: "weather_unknown" };
  }

  const gap = input.expectedKwh - input.actualKwh;
  const gapKwh = round3(gap);
  const weatherErrorKwh = round3(input.expectedKwh - weatherAdjusted);
  const gapIls = round2(gapMoney(gap, ratio, input.tariff));
  const weatherErrorIls = round2(gapMoney(input.expectedKwh - weatherAdjusted, ratio, input.tariff));
  return {
    available: true,
    method: "weather-adjusted-baseline",
    weatherBasis: "period",
    weatherAdjustedExpectedKwh: round3(weatherAdjusted),
    gapKwh,
    gapIls,
    weatherErrorKwh,
    // The remainders, so the two parts add up to the rounded gap exactly.
    equipmentCorrectionKwh: round3(gapKwh - weatherErrorKwh),
    weatherErrorIls,
    equipmentCorrectionIls: round2(gapIls - weatherErrorIls)
  };
}

/**
 * Confidence from the evidence behind the numbers, not from the model having run:
 * measured production 0.5, observed weather 0.3, and 0.2 when the measured day has
 * a weather-adjusted baseline. So an estimate is always "low", and only a
 * measured day with its own weather is "high".
 *
 * The cause stays at "medium" even then: the split separates weather from
 * equipment, with 10-16 % noise on one day (ADR-0012), but cannot tell dirt
 * from a fault. Without a split the causes are model weights.
 */
export function lossConfidence(
  input: Pick<LossEvaluationInput, "mode" | "weather">,
  hasSplit: boolean
): Pick<LossBreakdown, "confidence" | "confidenceScore" | "causeConfidence"> {
  const score =
    (input.mode === "real" ? 0.5 : 0) + (input.weather?.source === "observed" ? 0.3 : 0) + (hasSplit ? 0.2 : 0);
  return {
    confidence: score > 0.8 ? "high" : score >= 0.5 ? "medium" : "low",
    confidenceScore: round2(score),
    causeConfidence: hasSplit ? "medium" : "low"
  };
}

@Injectable()
export class LossEngine {
  calculateLoss(input: LossEvaluationInput): LossBreakdown | null {
    // Forecast mode has no actual production (not even estimated), so loss is 0 conceptually.
    // Potential risks are handled by Recommendation engine instead.
    if (
      !Number.isFinite(input.actualKwh) || input.actualKwh < 0 ||
      !Number.isFinite(input.expectedKwh) || input.expectedKwh < 0 ||
      input.mode === "forecast"
    ) {
      return null;
    }

    const lossKwh = Math.max(0, input.expectedKwh - input.actualKwh);

    // Dual-Tariff Financial Splitting (one clamped ratio for totals and attribution)
    const ratio = clampRatio(input.selfConsumptionRatio);
    const selfUseLossKwh = lossKwh * ratio;
    const exportLossKwh = lossKwh * (1 - ratio);

    const selfConsumptionLossIls = selfUseLossKwh * input.tariff.importRate;
    const exportLossIls = exportLossKwh * input.tariff.exportRate;
    const totalMoneyLossIls = selfConsumptionLossIls + exportLossIls;

    // Root Cause Analysis (attributing KWH loss proportionally to the degradation factors)
    // The sum of degradations (1 - factor) gives us relative weights.
    // Factors outside 0..1 or not numbers would give negative or NaN shares.
    const degradation = (factor: number) => (Number.isFinite(factor) ? 1 - clampUnit(factor) : 0);
    const degCloud = degradation(input.factors.cloud);
    const degTemp = degradation(input.factors.temperature);
    const degDust = degradation(input.factors.dust);
    const degSoil = degradation(input.factors.soiling);

    const totalDegradation = degCloud + degTemp + degDust + degSoil;
    
    const attribution = attributeLoss(input, ratio);
    const { confidence, confidenceScore, causeConfidence } = lossConfidence(input, attribution.available);
    const causes: LossBreakdown["causes"] = {};
    if (attribution.available && lossKwh > 0) {
      // With a measured period the split is the better evidence; keep causes
      // consistent with it. Weather (clouds, heat) is the weather error. The rest
      // is on the system, and one day cannot tell dirt from a fault, so it is
      // not called dust.
      const weather = Math.min(Math.max(attribution.weatherErrorKwh, 0), lossKwh);
      causes.clouds = weather;
      causes.temperature = 0;
      causes.equipment = lossKwh - weather;
    } else if (totalDegradation > 0 && lossKwh > 0) {
      causes.clouds = (degCloud / totalDegradation) * lossKwh;
      causes.temperature = (degTemp / totalDegradation) * lossKwh;
      causes.dust = ((degDust + degSoil) / totalDegradation) * lossKwh;
    }

    return {
      mode: input.mode,
      totalLossKwh: round3(lossKwh),
      totalMoneyLossIls: Math.round(totalMoneyLossIls * 100) / 100,
      selfConsumptionLossIls: Math.round(selfConsumptionLossIls * 100) / 100,
      exportLossIls: Math.round(exportLossIls * 100) / 100,
      confidence,
      confidenceScore,
      causeConfidence,
      causes,
      attribution,
    };
  }
}
