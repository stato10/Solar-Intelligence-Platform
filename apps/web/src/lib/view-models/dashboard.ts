import type { DashboardAggregateData, DashboardIntelligence } from "@/lib/contracts";
import type { IntelligenceLossBreakdown } from "@/lib/contracts/dashboard";
import {
  formatCurrency,
  formatMoneyPerPeriod,
  formatPercent,
  formatKwh,
  formatScore,
  formatTimeRange,
  formatDate,
  deviationToStatus,
  resolveAggregateCurrency,
  type CurrencyFormatOptions,
  type SemanticStatus,
} from "@/lib/utils/formatters";
import { withProductionAlert } from "./production-alert";
import { shiftSavings } from "./shift-savings";
import { productionComparison, type ProductionComparison } from "./production-comparison";

/**
 * A loss breakdown that can be displayed, or null for a missing one or for the
 * `{ error: true }` object the API sends when the calculation failed.
 */
export function usableLossBreakdown(
  value: DashboardIntelligence["lossBreakdown"]
): IntelligenceLossBreakdown | null {
  if (!value || "error" in value) return null;
  return value;
}

// ---------------------------------------------------------------------------
// Shared UI contracts (spec: docs/redesign/01-state-contracts.md)
// ---------------------------------------------------------------------------
/**
 * Five-value product state used to route hero copy, action groupings,
 * and empty-state treatments across every page. Superset of SemanticStatus
 * so existing components keep working.
 */
export type SystemState =
  | "healthy"       // all metrics within expected ranges
  | "optimization"  // no faults, but measurable upside remains
  | "warning"       // soft degradation, action recommended
  | "critical"      // active loss, action required
  | "no-data";      // site not yet connected / ingestion gap

/**
 * Threshold in N.IS/month below which a healthy system is not flagged as
 * having meaningful optimization headroom. Kept low enough to surface the
 * "you still have room to grow" message when relevant.
 */
const OPTIMIZATION_HEADROOM_MIN_ILS = 10;

// ---------------------------------------------------------------------------
// Section 1 — Hero Insight
// ---------------------------------------------------------------------------
export interface HeroInsightVm {
  /** Short headline: what is happening */
  headline: string;
  /** Human-readable explanation */
  explanation: string;
  /** Formatted money impact (e.g. "₪87.60") */
  moneyImpact: string;
  /** Period label for the money figure */
  moneyPeriod: string;
  /** Semantic status for visual color coding (legacy 3-value) */
  status: SemanticStatus;
  /**
   * Five-value system state used by the redesigned hero and action lanes.
   * Maps onto but is richer than `status`. Safe to ignore for legacy
   * consumers; `status` still drives existing styling paths.
   */
  systemState: SystemState;
  /** Optimization headroom in N.IS/month, used by optimization/healthy hero copy */
  optimizationHeadroomIls: number;
  /** Status label for badge */
  statusLabel: string;
  /** Primary CTA text */
  ctaLabel: string;
  /** Type of CTA for future lead routing */
  ctaType: "cleaning" | "optimization" | "monitoring" | "battery" | "ev" | "automation" | "general";
  /** Underlying reason for issues if any */
  primaryCause?: string;
}

// ---------------------------------------------------------------------------
// Section 2 — Performance Summary
// ---------------------------------------------------------------------------
export interface PerformanceCardVm {
  label: string;
  value: string;
  status: SemanticStatus;
}

export interface PerformanceVm {
  /** True when the figures are inverter readings, not the engine's estimate. */
  measured: boolean;
  expected: PerformanceCardVm;
  production: PerformanceCardVm;
  performanceStatus: ProductionComparison["performanceStatus"];
  insight: string;
}

// ---------------------------------------------------------------------------
// Section 3 — Maintenance Summary
// ---------------------------------------------------------------------------
export interface MaintenanceSummaryVm {
  soilingScore: string;
  soilingLoss: string;
  cleaningRecommended: boolean;
  /** False when there is no cleaning date to estimate dirt from. */
  soilingKnown: boolean;
  cleaningDate: string;
  soilingExplanation: string;
  heatScore: string;
  heatLoss: string;
  heatWindow: string;
  alertCount: number;
  alerts: Array<{
    id: string;
    type: string;
    severity: "low" | "moderate" | "high";
    message: string;
    actionHint?: string;
    moneyImpact?: string;
  }>;
}

// ---------------------------------------------------------------------------
// Section 4 — Savings Summary
// ---------------------------------------------------------------------------
export interface SavingsSummaryVm {
  dailySavings: string;
  monthlySavings: string;
  yearlySavings: string;
  opportunityScore: string;
  opportunityValue: string;
  /** New: maintenance leakage from intelligence */
  maintenanceLeakage?: string;
  /** New: current vs optimal gap */
  headroom?: string;
}

// ---------------------------------------------------------------------------
// Section 5 — Usage Window
// ---------------------------------------------------------------------------
export interface UsageWindowVm {
  windowText: string;
  windowStart: string;
  windowEnd: string;
  selfConsumptionScore: string;
  /** Per month, e.g. "₪39 / month"; null when shifting loads saves nothing. */
  estimatedSavings: string | null;
  estimatedSavingsMonthly: number;
  actions: string[];
}

// ---------------------------------------------------------------------------
// Section 6 — Recommendations (kept for backward compat)
// ---------------------------------------------------------------------------
export interface DashboardRecommendationVm {
  id: string;
  title: string;
  message: string;
  severity: "low" | "moderate" | "high";
}

// ---------------------------------------------------------------------------
// Full Dashboard ViewModel
// ---------------------------------------------------------------------------
export interface DashboardPageViewModel {
  hero: HeroInsightVm;
  performance: PerformanceVm;
  maintenance: MaintenanceSummaryVm;
  savings: SavingsSummaryVm;
  usageWindow: UsageWindowVm;
  recommendations: DashboardRecommendationVm[];
  providers: { weather: string; solar: string; engine: string };
  generatedAt: string;
  siteId: string;
  siteName?: string;
}

// ---------------------------------------------------------------------------
// SystemState derivation (spec: docs/redesign/01-state-contracts.md §1)
// ---------------------------------------------------------------------------
/**
 * Resolve the five-value SystemState from the legacy SemanticStatus plus the
 * optimization headroom signal. Precedence: `critical > warning > optimization
 * > healthy`. `no-data` overrides everything (see `forceNoData`).
 *
 * Callers that know the site is unconnected (no `activeSiteId` cookie, no
 * ingestion for ≥24h, etc.) must pass `forceNoData = true`; the detection
 * itself lives at the page boundary because it depends on auth / cookies
 * the view-model layer cannot see.
 */
function deriveSystemState(
  legacyStatus: SemanticStatus,
  optimizationHeadroomIls: number,
  forceNoData = false,
): SystemState {
  if (forceNoData) return "no-data";
  if (legacyStatus === "critical") return "critical";
  if (legacyStatus === "warning") return "warning";
  if (optimizationHeadroomIls >= OPTIMIZATION_HEADROOM_MIN_ILS) return "optimization";
  return "healthy";
}

// ---------------------------------------------------------------------------
// Intelligence-first Hero derivation
// ---------------------------------------------------------------------------
function deriveHeroFromIntelligence(
  intel: DashboardIntelligence,
  fmt: CurrencyFormatOptions,
  forceNoData = false,
): HeroInsightVm {
  const status = intel.status;
  const PERIOD_LABELS: Record<string, string> = {
    daily: "daily impact",
    weekly: "weekly impact",
    monthly: "monthly impact",
    yearly: "yearly impact",
    recoverable: "recoverable value",
  };

  const legacyStatus = status.level as SemanticStatus;
  const optimizationHeadroomIls = intel.profit?.headroomMonthlyIls ?? 0;
  const systemState = deriveSystemState(legacyStatus, optimizationHeadroomIls, forceNoData);

  return {
    headline: status.headline,
    explanation: status.primaryCause,
    moneyImpact: formatCurrency(status.moneyImpactIls, fmt),
    moneyPeriod: PERIOD_LABELS[status.moneyPeriod] ?? status.moneyPeriod,
    status: legacyStatus,
    systemState,
    optimizationHeadroomIls,
    statusLabel: status.statusLabel,
    ctaLabel: status.cta.label,
    ctaType: status.cta.type as HeroInsightVm["ctaType"],
    primaryCause: status.primaryCause,
  };
}

// ---------------------------------------------------------------------------
// Fallback: client-side Hero derivation (for old cached snapshots)
// ---------------------------------------------------------------------------
function deriveHeroFallback(
  data: DashboardAggregateData,
  fmt: CurrencyFormatOptions,
  forceNoData = false,
): HeroInsightVm {
  const devPercent = data.benchmark.productionDeviationPercent;
  const cleaningRec = data.soiling.cleaningRecommended;
  const optimizationHeadroomIls = data.optimization.estimatedValue ?? 0;

  if (cleaningRec && Math.abs(devPercent) > 5) {
    const legacyStatus: SemanticStatus = "warning";
    return {
      headline: "Cleaning recommended: dirt is estimated to cost you energy",
      explanation: `Dirt and heat are estimated to cut production by ${formatPercent(Math.abs(devPercent))}.`,
      moneyImpact: formatCurrency(data.optimization.estimatedValue, fmt),
      moneyPeriod: "recoverable value",
      status: legacyStatus,
      systemState: deriveSystemState(legacyStatus, optimizationHeadroomIls, forceNoData),
      optimizationHeadroomIls,
      statusLabel: "Attention Needed",
      ctaLabel: "Schedule Cleaning",
      ctaType: "cleaning",
    };
  }

  if (Math.abs(devPercent) > 10) {
    const legacyStatus: SemanticStatus = "critical";
    return {
      headline: "High estimated losses from dirt and heat",
      explanation: `Dirt and heat are estimated to cut production by ${formatPercent(Math.abs(devPercent))}.`,
      moneyImpact: formatCurrency(data.financial.monthlyEstimatedSavings, fmt),
      moneyPeriod: "monthly savings at risk",
      status: legacyStatus,
      systemState: deriveSystemState(legacyStatus, optimizationHeadroomIls, forceNoData),
      optimizationHeadroomIls,
      statusLabel: "Action Required",
      ctaLabel: "Review Optimization",
      ctaType: "optimization",
    };
  }

  if (cleaningRec) {
    const legacyStatus: SemanticStatus = "warning";
    return {
      headline: "Panel cleaning is recommended",
      explanation: data.soiling.explanation,
      moneyImpact: formatCurrency(data.optimization.estimatedValue, fmt),
      moneyPeriod: "optimization potential",
      status: legacyStatus,
      systemState: deriveSystemState(legacyStatus, optimizationHeadroomIls, forceNoData),
      optimizationHeadroomIls,
      statusLabel: "Maintenance Suggested",
      ctaLabel: "Schedule Cleaning",
      ctaType: "cleaning",
    };
  }

  const legacyStatus: SemanticStatus = "good";
  return {
    headline: "No large losses are estimated",
    explanation: "Estimated dirt and heat losses are small. This is not a reading from your inverter.",
    moneyImpact: formatCurrency(data.financial.monthlyEstimatedSavings, fmt),
    moneyPeriod: "monthly estimated savings",
    status: legacyStatus,
    systemState: deriveSystemState(legacyStatus, optimizationHeadroomIls, forceNoData),
    optimizationHeadroomIls,
    statusLabel: "On Track",
    ctaLabel: "View Details",
    ctaType: "general",
  };
}

// ---------------------------------------------------------------------------
// Main mapper
// ---------------------------------------------------------------------------
/**
 * Options accepted by the dashboard mapper.
 *
 * `forceNoData` promotes the hero to `systemState === "no-data"` regardless of
 * what the engine returned — callers pass this when auth/ingestion signals
 * that live outside the aggregate (no `activeSiteId` cookie, no telemetry in
 * 24h, etc.) prove the user isn't actually connected yet.
 */
export interface DashboardViewModelOptions {
  forceNoData?: boolean;
}

export function toDashboardPageViewModel(
  data: DashboardAggregateData,
  options: DashboardViewModelOptions = {},
): DashboardPageViewModel {
  const { forceNoData = false } = options;
  const devPercent = data.benchmark.productionDeviationPercent;
  const devStatus = deviationToStatus(devPercent);
  const intel = data.intelligence;
  // Currency comes from the tariff block the backend echoes on the
  // aggregate; older cached snapshots fall back to ILS.
  const fmt = resolveAggregateCurrency(data);

  // Prefer backend intelligence for hero; fall back to client-side derivation
  const modelledHero = intel
    ? deriveHeroFromIntelligence(intel, fmt, forceNoData)
    : deriveHeroFallback(data, fmt, forceNoData);
  const hero = withProductionAlert(modelledHero, data.productionMonitoring?.alert);

  const production = productionComparison(data);

  // Build intelligence-enriched alerts for the maintenance summary
  const intelligenceAlerts = intel?.alerts ?? [];
  const maintenanceAlerts = intelligenceAlerts.filter(
    (a) => a.category === "maintenance" || a.category === "production"
  );

  // Merge raw risk alerts with intelligence alerts for richer display
  const mergedAlerts = maintenanceAlerts.length > 0
    ? maintenanceAlerts.map((a) => ({
        id: a.id,
        type: a.category,
        severity: a.severity,
        message: a.message,
        actionHint: a.actionHint,
        moneyImpact: a.moneyImpactIls ? formatCurrency(a.moneyImpactIls, fmt) : undefined,
      }))
    : data.risks.alerts.map((a, i) => ({
        id: `alert-${i}`,
        type: a.riskType,
        severity: a.severity,
        message: a.message,
      }));

  // Build savings with intelligence profit data when available
  const shift = shiftSavings(data.selfConsumption.estimatedSavingsIls).monthly;
  // Less than half a unit would be shown as 0, so it is no saving to offer.
  const shiftMonthly = Math.round(shift) >= 1 ? shift : 0;
  const savings: SavingsSummaryVm = {
    dailySavings: formatCurrency(intel?.profit.dailySavingsIls ?? data.financial.dailyEstimatedSavings, fmt),
    monthlySavings: formatCurrency(intel?.profit.monthlySavingsIls ?? data.financial.monthlyEstimatedSavings, fmt),
    yearlySavings: formatCurrency(intel?.profit.yearlySavingsIls ?? data.financial.yearlyOptimizationPotential, fmt),
    opportunityScore: formatScore(data.optimization.opportunityScore),
    opportunityValue: formatCurrency(data.optimization.estimatedValue, fmt),
    maintenanceLeakage: intel ? formatCurrency(intel.profit.maintenanceLeakageMonthlyIls, fmt) : undefined,
    headroom: intel ? formatCurrency(intel.profit.headroomMonthlyIls, fmt) : undefined,
  };

  return {
    hero,

    performance: {
      measured: production.measured,
      expected: { label: production.expectedLabel, value: production.expectedProductionText, status: "good" },
      production: {
        label: `${production.productionLabel} (${production.productionDeviationText})`,
        value: production.productionText,
        status: production.measured ? (production.performanceStatus === "underperforming" ? "warning" : "good") : devStatus,
      },
      performanceStatus: production.performanceStatus,
      insight: production.insight,
    },

    maintenance: {
      soilingKnown: data.soiling.basis !== "unknown",
      soilingScore: data.soiling.basis === "unknown" ? "" : formatScore(data.soiling.score),
      soilingLoss: data.soiling.basis === "unknown" ? "not estimated" : formatPercent(data.soiling.estimatedLossPercent),
      cleaningRecommended: data.soiling.cleaningRecommended,
      cleaningDate: formatDate(data.soiling.recommendedCleaningDate),
      soilingExplanation: data.soiling.explanation,
      heatScore: formatScore(data.heat.score),
      heatLoss: formatPercent(data.heat.estimatedLossPercent),
      heatWindow: formatTimeRange(data.heat.peakHeatWindowStart, data.heat.peakHeatWindowEnd),
      alertCount: mergedAlerts.length,
      alerts: mergedAlerts,
    },

    savings,

    usageWindow: {
      windowText: formatTimeRange(
        data.selfConsumption.recommendedUsageWindow.start,
        data.selfConsumption.recommendedUsageWindow.end
      ),
      windowStart: data.selfConsumption.recommendedUsageWindow.start,
      windowEnd: data.selfConsumption.recommendedUsageWindow.end,
      selfConsumptionScore: formatScore(data.selfConsumption.selfConsumptionScore),
      estimatedSavings: shiftMonthly > 0 ? formatMoneyPerPeriod(shiftMonthly, "month", fmt) : null,
      estimatedSavingsMonthly: shiftMonthly,
      actions: data.selfConsumption.actions,
    },

    recommendations: data.optimization.recommendations.map((item) => ({
      id: item.id,
      title: item.title,
      message: item.message,
      severity: item.severity,
    })),

    providers: {
      weather: data.providers.weather,
      solar: data.providers.solar,
      engine: data.providers.engine,
    },

    generatedAt: formatDate(data.generatedAt),
    siteId: data.siteId,
    siteName: data.siteName,
  };
}
