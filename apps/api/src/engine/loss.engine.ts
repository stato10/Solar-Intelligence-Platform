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
  attribution: LossAttribution;
}

/**
 * The expected-vs-actual gap split in two (ADR-0010).
 * - weatherError = expected - weatherAdjustedExpected: what the weather that
 *   happened explains. Not actionable; a measure of forecast quality.
 * - equipmentCorrection = weatherAdjustedExpected - actual: what is left
 *   (soiling, dust, degradation, clipping, faults). The actionable part.
 *
 * The baseline applies the cloud-cover and temperature factors only. The
 * radiation factor is left out: today it is the *current* GHI over a fixed
 * clear-sky value, which is instantaneous (0 at night) and already contains
 * the cloud attenuation, so it would double-count clouds. A period clear-sky
 * index replaces the cloud factor once the forecast router exists (X7).
 *
 * Signs: the factors are at most 1, so weatherError is never negative with
 * this baseline; equipmentCorrection is negative when the system beat the
 * weather-adjusted baseline. Money uses the same tariff blend as the totals,
 * but the parts are signed while `totalLossKwh` is floored at 0, so they only
 * add up to the total when actual <= expected.
 */
export interface LossAttribution {
  method: "weather-adjusted-baseline";
  /** "measured" when actual production is real telemetry, "modelled" when it is itself an estimate. */
  equipmentBasis: "measured" | "modelled";
  weatherAdjustedExpectedKwh: number;
  weatherErrorKwh: number;
  equipmentCorrectionKwh: number;
  weatherErrorIls: number;
  equipmentCorrectionIls: number;
}

const round2 = (value: number) => Math.round(value * 100) / 100;
const round3 = (value: number) => Math.round(value * 1000) / 1000;
const unit = (value: number) => (Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 1);

/** Pure split of expected-vs-actual into weather error and equipment correction. */
export function attributeLoss(
  input: Pick<LossEvaluationInput, "mode" | "expectedKwh" | "actualKwh" | "selfConsumptionRatio" | "tariff" | "factors">
): LossAttribution {
  const { cloud, temperature } = input.factors;
  const weatherAdjusted = input.expectedKwh * unit(cloud) * unit(temperature);
  const weatherError = input.expectedKwh - weatherAdjusted;
  const equipment = weatherAdjusted - input.actualKwh;
  const ratio = unit(input.selfConsumptionRatio);
  const blendedRate = ratio * input.tariff.importRate + (1 - ratio) * input.tariff.exportRate;
  return {
    method: "weather-adjusted-baseline",
    equipmentBasis: input.mode === "real" ? "measured" : "modelled",
    weatherAdjustedExpectedKwh: round3(weatherAdjusted),
    weatherErrorKwh: round3(weatherError),
    equipmentCorrectionKwh: round3(equipment),
    weatherErrorIls: round2(weatherError * blendedRate),
    equipmentCorrectionIls: round2(equipment * blendedRate)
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

    // Dual-Tariff Financial Splitting
    const selfUseLossKwh = lossKwh * input.selfConsumptionRatio;
    const exportLossKwh = lossKwh * (1 - input.selfConsumptionRatio);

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
      attribution: attributeLoss(input),
    };
  }
}
