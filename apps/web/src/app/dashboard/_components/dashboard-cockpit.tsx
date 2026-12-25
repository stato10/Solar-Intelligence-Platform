import type { PerformanceVm } from "@/lib/view-models/dashboard";
import type { OnboardingSubstate } from "@/lib/view-models/onboarding";
import { cn } from "@/lib/utils";
import { EstimatedSurface } from "@/components/dashboard/EstimatedBadge";
import { PerformanceStatsGrid } from "@/components/dashboard/PerformanceStatsGrid";
import { WhatIfSimulator } from "@/components/dashboard/WhatIfSimulator";

interface DashboardCockpitProps {
  performance: PerformanceVm;
  currentMonthlyIls: number;
  cleaningRecoverableMonthlyIls: number;
  headroomMonthlyIls: number;
  isEstimated: boolean;
  /** Zero-data: dimmed (spec 12 §3) so the hero's Connect CTA stays dominant. */
  dimmed: boolean;
  substate: OnboardingSubstate;
}

/**
 * Numeric cockpit beside the hero. One column next to the hero on wide
 * screens (the last card takes any extra height, so both columns end flush),
 * a two-card row on tablets, and stacked on phones.
 */
export function DashboardCockpit({
  performance,
  currentMonthlyIls,
  cleaningRecoverableMonthlyIls,
  headroomMonthlyIls,
  isEstimated,
  dimmed,
  substate,
}: DashboardCockpitProps) {
  return (
    <aside
      className={cn(
        "fill-grid grid min-w-0 grid-cols-1 content-start gap-4 md:grid-cols-2 xl:grid-cols-1 xl:grid-rows-[auto_1fr]",
        dimmed && "opacity-75",
      )}
      data-layout="cockpit"
      data-estimated={isEstimated ? "true" : undefined}
      data-substate={substate}
    >
      <EstimatedSurface active={isEstimated && !performance.measured}>
        <PerformanceStatsGrid performance={performance} />
      </EstimatedSurface>

      <EstimatedSurface active={isEstimated}>
        <WhatIfSimulator
          currentMonthlyIls={currentMonthlyIls}
          cleaningRecoverableMonthlyIls={cleaningRecoverableMonthlyIls}
          headroomMonthlyIls={headroomMonthlyIls}
        />
      </EstimatedSurface>

    </aside>
  );
}
