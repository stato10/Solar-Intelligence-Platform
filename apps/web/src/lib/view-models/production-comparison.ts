import type { DashboardAggregateData } from "@/lib/contracts";
import { formatKwh, formatPercent } from "@/lib/utils/formatters";
import { measuredDay, type LossSplitView } from "./loss-card";

/**
 * Expected against produced energy, for Savings and the dashboard. Inverter
 * readings when a day was measured; otherwise the engine's estimate, which must
 * never be labelled as production the owner's system made.
 */
export interface ProductionComparison {
  measured: boolean;
  expectedLabel: string;
  expectedProductionText: string;
  productionLabel: string;
  productionText: string;
  productionDeviationText: string;
  /** "estimated": nothing was measured, so there is no verdict. */
  performanceStatus: "good" | "underperforming" | "above" | "estimated";
  insight: string;
}

const MEASURED: Record<LossSplitView["verdict"], Pick<ProductionComparison, "performanceStatus" | "insight">> = {
  equipment_loss: {
    performanceStatus: "underperforming",
    insight: "Your inverter reported less than the system should have made in that day's weather.",
  },
  within_baseline: {
    performanceStatus: "good",
    insight: "Your inverter's readings match what the system should have made in that day's weather.",
  },
  above_baseline: {
    performanceStatus: "above",
    insight: "Your inverter reported more than the system was expected to make in that day's weather.",
  },
};

export function productionComparison(data: DashboardAggregateData): ProductionComparison {
  const day = measuredDay(data.intelligence?.lossBreakdown);
  if (day && day.expectedKwh > 0) {
    const deviation = ((day.actualKwh - day.expectedKwh) / day.expectedKwh) * 100;
    return {
      measured: true,
      expectedLabel: "Expected in that weather",
      expectedProductionText: formatKwh(day.expectedKwh),
      productionLabel: `Measured on ${day.date}`,
      productionText: formatKwh(day.actualKwh),
      productionDeviationText: formatPercent(deviation),
      ...MEASURED[day.verdict],
    };
  }
  const { benchmark } = data;
  return {
    measured: false,
    expectedLabel: "Expected, typical day",
    expectedProductionText: formatKwh(benchmark.expectedProductionKwh),
    productionLabel: "Estimated after losses",
    productionText: formatKwh(benchmark.actualProductionKwh),
    productionDeviationText: formatPercent(benchmark.productionDeviationPercent),
    performanceStatus: "estimated",
    insight: `Estimated from ${data.soiling.basis === "unknown" ? "heat loss; dirt is not estimated" : "dirt and heat losses"}. Measured production replaces this once your inverter has reported a full day.`,
  };
}
