import type { IntelligenceInput } from "./intelligence.types";
import { OpportunityEngineService } from "./opportunity-engine.service";

function automationOffered(estimatedSavingsIls: number): boolean {
  const input = {
    siteId: "s1",
    optimization: { recommendations: [] },
    selfConsumption: {
      selfConsumptionScore: 57,
      estimatedSavingsIls,
      recommendedUsageWindow: { start: "12:00", end: "14:00" },
      actions: []
    },
    benchmark: { actualExportKwh: 0, exportDeviationPercent: 0 },
    financial: { yearlyOptimizationPotential: 0 }
  } as unknown as IntelligenceInput;
  return new OpportunityEngineService().derive(input).some((item) => item.type === "automation");
}

describe("OpportunityEngineService", () => {
  it("does not sell automation to an owner who has nothing left to shift (X50)", () => {
    expect(automationOffered(5)).toBe(true);
    expect(automationOffered(0)).toBe(false);
  });
});
