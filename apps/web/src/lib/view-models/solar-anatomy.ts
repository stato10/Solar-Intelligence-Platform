import type { DashboardAggregateData } from "@/lib/contracts";
import type { SolarAnatomyInput } from "@/components/dashboard/solar-anatomy/model";

/**
 * Numbers for the "How your system works" figure, straight from the aggregate.
 * Null when there is no usable forecast: the figure would only show an empty meter.
 */
export function toSolarAnatomyInput(data: DashboardAggregateData | null | undefined): SolarAnatomyInput | null {
  const dailyKwh = data?.forecast?.expectedDailyKwh;
  if (typeof dailyKwh !== "number" || !Number.isFinite(dailyKwh) || dailyKwh <= 0) return null;
  return {
    dailyKwh,
    soilingLossPercent: data?.soiling?.estimatedLossPercent ?? 0,
    heatLossPercent: data?.heat?.estimatedLossPercent ?? 0,
  };
}
