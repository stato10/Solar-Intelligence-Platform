import type { LossBreakdown } from "./loss.engine";
import { RecommendationEngine } from "./recommendation.engine";

describe("RecommendationEngine cleaning rule (X46)", () => {
  const loss: LossBreakdown = {
    mode: "real",
    totalLossKwh: 12,
    totalMoneyLossIls: 6,
    selfConsumptionLossIls: 5,
    exportLossIls: 1,
    confidence: "high",
    confidenceScore: 1,
    causeConfidence: "medium",
    causes: { equipment: 12 },
    attribution: { available: false, reason: "weather_unknown" }
  };
  const cleaning = (recommended: boolean) =>
    new RecommendationEngine().generateRecommendations(loss, 0, 90, recommended).find((r) => r.type === "cleaning");

  it("does not call an unexplained loss dirt when the cleaning date does not support it", () => {
    expect(cleaning(false)).toBeUndefined();
  });

  it("recommends cleaning with the confidence of the cause, not of the loss", () => {
    expect(cleaning(true)?.confidence).toBe("medium");
  });

  it("recommends cleaning a home system whose dirt loss is a few kWh", () => {
    // 10 % of 36.1 kWh, with heat taking another 1.39 kWh: 5 kWh worth 2.50 a day.
    const home: LossBreakdown = { ...loss, mode: "forecast", totalLossKwh: 5, totalMoneyLossIls: 2.5, causes: { dust: 3.61, temperature: 1.39 } };
    const rec = new RecommendationEngine().generateRecommendations(home, 0, 90, true).find((r) => r.type === "cleaning");
    expect(rec?.impactIls).toBeCloseTo(3.61 * 0.5 * 30, 5);
    const clean = { ...home, causes: { dust: 0, temperature: 5 } };
    expect(new RecommendationEngine().generateRecommendations(clean, 0, 90, true).some((r) => r.type === "cleaning")).toBe(false);
  });

  it("values shifting loads by what shifting saves", () => {
    const shift = new RecommendationEngine().generateRecommendations(loss, 38.7, 57, false).find((r) => r.type === "automation");
    expect(shift?.impactIls).toBe(38.7);
  });
});
