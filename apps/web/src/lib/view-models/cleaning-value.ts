import type { DashboardAggregateData } from "@/lib/contracts";

/**
 * Monthly money that cleaning could win back: dirt's share of the soiling + heat
 * leakage. 0 when dirt is not estimated, because heat cannot be cleaned off.
 */
export function cleaningRecoverableMonthly(
  data: Pick<DashboardAggregateData, "soiling" | "heat">,
  leakageMonthly: number,
): number {
  const soiling = Math.max(0, data.soiling.estimatedLossPercent);
  const total = soiling + Math.max(0, data.heat.estimatedLossPercent);
  return total > 0 ? (leakageMonthly * soiling) / total : 0;
}
