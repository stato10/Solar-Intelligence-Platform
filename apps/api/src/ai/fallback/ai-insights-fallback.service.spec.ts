import type { AiInsightContractInput } from "../contracts/ai-insight-v2";
import { AiInsightsFallbackService } from "./ai-insights-fallback.service";

/** Only the parts of the input that the maintenance and savings texts read. */
function input(): AiInsightContractInput {
  return {
    productCatalog: [],
    limits: {},
    aggregate: {
      siteId: "s1",
      forecast: { expectedDailyKwh: 40, expectedWeeklyKwh: 280, expectedMonthlyKwh: 1200 },
      soiling: {
        basis: "unknown",
        score: 100,
        estimatedLossPercent: 0,
        cleaningRecommended: false,
        recommendedCleaningDate: null,
        explanation: "The last cleaning date is unknown, so dirt is not estimated"
      },
      heat: { score: 50, estimatedLossPercent: 8, peakHeatWindowStart: "12:00", peakHeatWindowEnd: "14:00" },
      risks: { alerts: [] },
      optimization: { opportunityScore: 10, estimatedValue: 5, recommendations: [] },
      selfConsumption: {
        selfConsumptionScore: 80,
        recommendedUsageWindow: { start: "10:00", end: "14:00" },
        actions: [],
        estimatedSavingsIls: 1
      },
      benchmark: {
        performanceStatus: "good",
        insight: "x",
        expectedProductionKwh: 40,
        actualProductionKwh: 36.8,
        expectedExportKwh: 12,
        actualExportKwh: 11,
        productionDeviationPercent: -8,
        exportDeviationPercent: -8
      },
      financial: { monthlyEstimatedSavings: 400, dailyEstimatedSavings: 13, yearlyOptimizationPotential: 60 }
    }
  } as unknown as AiInsightContractInput;
}

describe("AI fallback without a cleaning date (X46)", () => {
  it("says dirt is not estimated and never quotes the placeholder numbers", () => {
    const output = new AiInsightsFallbackService().generate(input());
    const text = JSON.stringify(output);
    expect(text).toContain("dirt is not estimated");
    expect(text).toContain("Heat loss is 8.00%. Dirt is not estimated");
    expect(text).not.toContain("Soiling loss is");
    expect(text).not.toContain("soiling.score");
  });
});
