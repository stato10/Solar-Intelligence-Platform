import { CurrentStatusService } from "./current-status.service";
import type { IntelligenceInput } from "./intelligence.types";
import { MaintenanceIntelligenceService } from "./maintenance-intelligence.service";
import { ProfitLossService } from "./profit-loss.service";

const input = (deviation = -20) =>
  ({
    soiling: { estimatedLossPercent: 3, cleaningRecommended: false },
    heat: { estimatedLossPercent: 4 },
    risks: { alerts: [] },
    optimization: { estimatedValue: 10 },
    financial: {
      dailyEstimatedSavings: 21.7,
      dailySelfConsumptionValue: 17.5,
      dailyExportValue: 4.2,
      monthlyEstimatedSavings: 651,
      yearlyOptimizationPotential: 0
    },
    benchmark: { productionDeviationPercent: deviation, performanceStatus: "underperforming", insight: "low" },
    selfConsumption: { estimatedSavingsIls: 2.5 }
  }) as unknown as IntelligenceInput;

describe("modelled production is not a measurement", () => {
  it("raises no production fault from an estimate", () => {
    expect(new MaintenanceIntelligenceService().derive(input())).toEqual([]);
  });

  it("states an estimate as an estimate", () => {
    const status = new CurrentStatusService();
    expect(status.derive(input()).primaryCause).toBe("Dirt and heat are estimated to cut production by 20.0%.");
    const undated = { ...input(), soiling: { ...input().soiling, basis: "unknown" as const, estimatedLossPercent: 0 } };
    expect(status.derive(undated).primaryCause).toBe("Heat is estimated to cut production by 20.0%.");
    expect(status.derive(input(-1)).headline).toBe("No large losses are estimated");
  });
});

describe("ProfitLossService", () => {
  it("splits the daily value into used and sold energy, not into shifting potential", () => {
    expect(new ProfitLossService().derive(input())).toMatchObject({
      dailySavingsIls: 21.7,
      selfConsumptionValueDailyIls: 17.5,
      exportValueDailyIls: 4.2
    });
  });
});
