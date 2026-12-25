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

  it("values shifting loads by what shifting saves", () => {
    const shift = new RecommendationEngine().generateRecommendations(loss, 38.7, 57, false).find((r) => r.type === "automation");
    expect(shift?.impactIls).toBe(38.7);
  });
});
