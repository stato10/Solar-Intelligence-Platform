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
  hasHistoricalData: boolean;
  /**
   * Where the weather factors came from. "defaulted" = no weather data (a
   * fallback clear/average day), which must not be read as an observation.
   * Missing = defaulted.
   */
  weatherSource?: "observed" | "defaulted";
}

export interface LossBreakdown {
  mode: CalculationMode;
  totalLossKwh: number;
  totalMoneyLossIls: number;
  selfConsumptionLossIls: number;
  exportLossIls: number;
  confidence: "low" | "medium" | "high";
  confidenceScore: number;
  causes: {
    dust?: number;
    temperature?: number;
    clouds?: number;
  };
  attribution: LossAttribution | LossAttributionUnavailable;
}

/** Returned instead of a split when it would not be meaningful. */
export interface LossAttributionUnavailable {
  available: false;
  /**
   * no_telemetry: actual production is itself a model, so the "equipment"
   * part would only be the model's own dust/soiling/night assumptions.
   * weather_defaulted: no weather was observed. weather_unknown: a weather
   * factor is not a number.
   */
  reason: "no_telemetry" | "weather_defaulted" | "weather_unknown";
}

/**
 * The expected-vs-actual gap split in two (ADR-0010). Only for measured
 * production with observed weather.
 * - weatherError = expected - weatherAdjustedExpected: what the weather that
 *   happened explains. Not actionable; a measure of forecast quality.
 * - equipmentCorrection = weatherAdjustedExpected - actual: what is left
 *   (soiling, dust, degradation, clipping, faults). The actionable part.
 *
 * The baseline applies the cloud-cover and temperature factors only. The
 * radiation factor is left out: it is the *current* GHI over a fixed
 * clear-sky value, instantaneous (0 at night) and already containing the
 * cloud attenuation, so it would double-count clouds.
 *
 * Weather basis: the factors come from the current weather snapshot while
 * expected/actual cover a whole period (a day), so the split is an
 * approximation and is marked confidence "low" until period weather exists
 * (forecast router, backlog X7).
 *
 * Signs: the factors are at most 1, so weatherError is never negative with
 * this baseline; equipmentCorrection is negative when the system beat the
 * weather-adjusted baseline. Money: `weatherErrorIls + equipmentCorrectionIls`
 * equals the signed money gap, which is `totalMoneyLossIls` when actual <=
 * expected (the totals are floored at 0).
 */
export interface LossAttribution {
  available: true;
  method: "weather-adjusted-baseline";
  weatherBasis: "current_snapshot";
  confidence: "low";
  weatherAdjustedExpectedKwh: number;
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

/** Signed money value of a kWh gap, with the same tariff blend as the totals. */
function gapMoney(kwh: number, ratio: number, tariff: SystemTariff): number {
  return kwh * ratio * tariff.importRate + kwh * (1 - ratio) * tariff.exportRate;
}

/**
 * Pure split of expected-vs-actual into weather error and equipment
 * correction. `ratio` must already be clamped (see clampRatio).
 */
export function attributeLoss(
  input: Pick<LossEvaluationInput, "mode" | "expectedKwh" | "actualKwh" | "tariff" | "factors" | "weatherSource">,
  ratio: number
): LossAttribution | LossAttributionUnavailable {
  if (input.mode !== "real") return { available: false, reason: "no_telemetry" };
  if (input.weatherSource !== "observed") return { available: false, reason: "weather_defaulted" };
  const { cloud, temperature } = input.factors;
  if (!Number.isFinite(cloud) || !Number.isFinite(temperature)) return { available: false, reason: "weather_unknown" };

  const weatherAdjusted = input.expectedKwh * clampUnit(cloud) * clampUnit(temperature);
  const weatherError = input.expectedKwh - weatherAdjusted;
  const gapIls = round2(gapMoney(input.expectedKwh - input.actualKwh, ratio, input.tariff));
  const weatherErrorIls = round2(gapMoney(weatherError, ratio, input.tariff));
  return {
    available: true,
    method: "weather-adjusted-baseline",
    weatherBasis: "current_snapshot",
    confidence: "low",
    weatherAdjustedExpectedKwh: round3(weatherAdjusted),
    weatherErrorKwh: round3(weatherError),
    equipmentCorrectionKwh: round3(weatherAdjusted - input.actualKwh),
    weatherErrorIls,
    // The remainder, so the two parts add up to the rounded money gap exactly.
    equipmentCorrectionIls: round2(gapIls - weatherErrorIls)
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

    // Confidence Score Calculation
    let score = 0;
    if (input.factors.radiation > 0) score += 0.3;
    if (input.factors.temperature > 0) score += 0.2;
    if (input.factors.cloud > 0) score += 0.3;
    if (input.hasHistoricalData) score += 0.2;

    // Force score to 1 if real hardware integration exists
    if (input.mode === "real") {
      score = 1.0;
    }

    let confidence: "low" | "medium" | "high" = "low";
    if (score > 0.8) confidence = "high";
    else if (score > 0.5) confidence = "medium";

    // Root Cause Analysis (attributing KWH loss proportionally to the degradation factors)
    // The sum of degradations (1 - factor) gives us relative weights.
    const degCloud = 1 - input.factors.cloud;
    const degTemp = 1 - input.factors.temperature;
    const degDust = 1 - input.factors.dust;
    const degSoil = 1 - input.factors.soiling;

    const totalDegradation = degCloud + degTemp + degDust + degSoil;
    
    const causes: LossBreakdown["causes"] = {};
    if (totalDegradation > 0 && lossKwh > 0) {
      causes.clouds = (degCloud / totalDegradation) * lossKwh;
      causes.temperature = (degTemp / totalDegradation) * lossKwh;
      causes.dust = ((degDust + degSoil) / totalDegradation) * lossKwh;
    }

    return {
      mode: input.mode,
      totalLossKwh: lossKwh,
      totalMoneyLossIls: Math.round(totalMoneyLossIls * 100) / 100,
      selfConsumptionLossIls: Math.round(selfConsumptionLossIls * 100) / 100,
      exportLossIls: Math.round(exportLossIls * 100) / 100,
      confidence,
      confidenceScore: score,
      causes,
      attribution: attributeLoss(input, ratio),
    };
  }
}
