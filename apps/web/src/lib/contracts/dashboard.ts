import type { ApiSuccessEnvelope } from "./common";

export interface DashboardAggregateRequest {
  siteId: string;
  latitude: number;
  longitude: number;
  systemSizeKw: number;
  lossPercent?: number;
  timezone?: string;
  generatedAt?: string;
  tariff?: {
    currency?: string;
    importRate?: number;
    exportRate?: number;
  };
}

export interface DashboardRiskAlert {
  riskType: string;
  severity: "low" | "moderate" | "high";
  message: string;
  expectedStart: string;
  expectedEnd: string;
}

export interface DashboardRecommendation {
  id: string;
  type: string;
  title: string;
  message: string;
  severity: "low" | "moderate" | "high";
  priority: number;
  estimatedValue: number;
  validFrom: string;
  validUntil: string;
  sourceModule: string;
}

// ---------------------------------------------------------------------------
// Intelligence Layer — backend-derived, additively attached to the aggregate
// response. Frontend view-models prefer this when present; otherwise fall
// back to local derivation for backward compatibility.
// ---------------------------------------------------------------------------
export type IntelligenceStatusLevel = "good" | "warning" | "critical";

export type IntelligenceMoneyPeriod =
  | "daily"
  | "weekly"
  | "monthly"
  | "yearly"
  | "recoverable";

export type IntelligenceCtaType =
  | "cleaning"
  | "optimization"
  | "monitoring"
  | "battery"
  | "ev"
  | "automation"
  | "general";

export type IntelligenceAlertCategory =
  | "maintenance"
  | "weather"
  | "production"
  | "financial";

export type IntelligenceOpportunityType =
  | "cleaning"
  | "battery"
  | "ev"
  | "automation";

export type IntelligenceConfidence = "low" | "medium" | "high";

export interface IntelligenceStatusBlock {
  level: IntelligenceStatusLevel;
  statusLabel: string;
  headline: string;
  primaryCause: string;
  moneyImpactIls: number;
  moneyPeriod: IntelligenceMoneyPeriod;
  cta: {
    label: string;
    type: IntelligenceCtaType;
  };
}

export interface IntelligenceProfitBlock {
  dailySavingsIls: number;
  monthlySavingsIls: number;
  yearlySavingsIls: number;
  maintenanceLeakageMonthlyIls: number;
  exportValueDailyIls: number;
  selfConsumptionValueDailyIls: number;
  currentMonthlyIls: number;
  optimalMonthlyIls: number;
  headroomMonthlyIls: number;
}

export interface IntelligenceAlertItem {
  id: string;
  severity: "low" | "moderate" | "high";
  category: IntelligenceAlertCategory;
  title: string;
  message: string;
  actionHint?: string;
  moneyImpactIls?: number;
}

export interface IntelligenceOpportunityItem {
  id: string;
  type: IntelligenceOpportunityType;
  title: string;
  description: string;
  estimatedValueIls: number;
  confidence: IntelligenceConfidence;
  priority: number;
}

/** Mirrors `LossBreakdown` produced by the API loss engine. */
export interface IntelligenceLossBreakdown {
  mode: "forecast" | "estimated" | "real";
  totalLossKwh: number;
  totalMoneyLossIls: number;
  selfConsumptionLossIls: number;
  exportLossIls: number;
  confidence: IntelligenceConfidence;
  confidenceScore: number;
  /** How well the cause is known, apart from the size of the loss. Missing on older snapshots. */
  causeConfidence?: IntelligenceConfidence;
  causes?: {
    /** Measured days: the loss the weather does not explain (dirt, shading or a fault). */
    equipment?: number;
    dust?: number;
    temperature?: number;
    clouds?: number;
  };
  /**
   * Site-local day (YYYY-MM-DD) of a measured day (ADR-0011). Without it the
   * values describe one typical day of the benchmark, never a month.
   */
  periodDate?: string;
  /** Source of the measured day's irradiance (ADR-0013); "cams" needs the Copernicus credit. */
  irradianceSource?: "open_meteo" | "cams";
  /** Weather error vs equipment correction (ADR-0010), shown on the loss card. */
  attribution?:
    | {
        available: true;
        method: "weather-adjusted-baseline";
        weatherBasis: "period";
        weatherAdjustedExpectedKwh: number;
        gapKwh: number;
        gapIls: number;
        weatherErrorKwh: number;
        equipmentCorrectionKwh: number;
        weatherErrorIls: number;
        equipmentCorrectionIls: number;
      }
    | {
        available: false;
        reason: "no_telemetry" | "weather_defaulted" | "weather_not_period_matched" | "weather_unknown";
      };
}

/** What the API sends instead of a breakdown when the loss calculation failed. */
export interface IntelligenceLossBreakdownFailure {
  error: true;
  message: string;
  mode: "forecast";
}

export interface DashboardIntelligence {
  status: IntelligenceStatusBlock;
  profit: IntelligenceProfitBlock;
  alerts: IntelligenceAlertItem[];
  opportunities: IntelligenceOpportunityItem[];
  generatedAt: string;
  lossBreakdown?: IntelligenceLossBreakdown | IntelligenceLossBreakdownFailure | null;
  /** Extended engine payloads — not yet consumed by the web UI. */
  estimation?: unknown;
  engineRecommendations?: unknown[];
  simulations?: unknown;
  debug?: unknown;
}

export interface DashboardAggregateData {
  siteId: string;
  siteName?: string;
  generatedAt: string;
  source: "DASHBOARD_AGGREGATED_V1";
  forecast: {
    expectedDailyKwh: number;
    expectedWeeklyKwh: number;
    expectedMonthlyKwh: number;
  };
  soiling: {
    /** "unknown": no cleaning date, so dirt is not estimated (score 100 and loss 0 are placeholders). Missing on older snapshots. */
    basis?: "cleaning_date" | "unknown";
    score: number;
    estimatedLossPercent: number;
    cleaningRecommended: boolean;
    recommendedCleaningDate: string | null;
    explanation: string;
  };
  heat: {
    score: number;
    estimatedLossPercent: number;
    peakHeatWindowStart: string;
    peakHeatWindowEnd: string;
  };
  risks: {
    alerts: DashboardRiskAlert[];
  };
  optimization: {
    opportunityScore: number;
    recommendations: DashboardRecommendation[];
    estimatedValue: number;
  };
  financial: {
    dailyEstimatedSavings: number;
    /** Parts of dailyEstimatedSavings; missing on snapshots cached before they existed. */
    dailySelfConsumptionValue?: number;
    dailyExportValue?: number;
    monthlyEstimatedSavings: number;
    yearlyOptimizationPotential: number;
  };
  benchmark: {
    /** "estimated": actual* are modelled, never a reading. Missing on older snapshots, which were all estimated. */
    productionSource?: "measured" | "estimated";
    expectedProductionKwh: number;
    actualProductionKwh: number;
    expectedExportKwh: number;
    actualExportKwh: number;
    productionDeviationPercent: number;
    exportDeviationPercent: number;
    performanceStatus: "good" | "underperforming" | "overexporting";
    insight: string;
  };
  selfConsumption: {
    recommendedUsageWindow: {
      start: string;
      end: string;
    };
    selfConsumptionScore: number;
    estimatedSavingsIls: number;
    actions: string[];
  };
  providers: {
    weather: string;
    solar: string;
    engine: string;
  };
  /**
   * Optional Intelligence Layer block. Added additively by the backend.
   * Older clients and older cached snapshots may omit this field, so
   * all consumers MUST treat it as optional.
   */
  intelligence?: DashboardIntelligence;
  /**
   * Tariff used for the calculation, echoed back by the backend so the
   * client can render money in the user's real currency. Optional because
   * older cached snapshots may omit it.
   */
  tariff?: {
    currency?: string;
    importRate?: number;
    exportRate?: number;
    /** "default": the site has no saved tariff. */
    ratesSource?: "owner" | "default";
    /** Percent of the production valued as used at home; the rest as sold. */
    selfUsePercent?: number;
    selfUseSource?: "measured" | "owner" | "estimated" | "default";
  };
  /**
   * Real inverter telemetry summary (Phase 9), on the site-backed aggregate
   * (`GET /dashboard/site/:siteId`) only. `status` is null without an inverter
   * connection. Missing on demo aggregates and when it could not be read.
   */
  telemetry?: {
    connected: boolean;
    vendor: string | null;
    status: "pending" | "active" | "error" | "disconnected" | null;
    lastReadingAt: string | null;
    last24hKwh: number | null;
    stale: boolean;
  };
  /** Measured production against the weather-adjusted expectation (ADR-0014). Site-backed aggregate only. */
  productionMonitoring?: ProductionMonitoring;
}

export type ProductionAlertKind =
  | "single_day_drop"
  | "persistent_underperformance"
  | "gradual_decline"
  | "repeated_outages";

export interface ProductionAlert {
  id: string;
  kind: ProductionAlertKind;
  severity: "low" | "moderate" | "high";
  /** YYYY-MM-DD, site-local. */
  since: string;
  lastDate: string;
  evidenceDays: number;
  /** Averages of the evidence days. */
  expectedKwh: number;
  actualKwh: number;
  dropPercent: number;
  lostKwh: number;
  affectedDaysPerMonth: number;
  irradianceSource: "open_meteo" | "cams";
  /** Null without a tariff. */
  money: {
    currency: string;
    perDay: number;
    perMonth: number;
    selfUsePercent: number;
    selfUseSource: "measured" | "owner" | "estimated" | "default";
  } | null;
}

export interface ProductionMonitoring {
  siteId: string;
  status: "not_connected" | "waiting_for_data" | "learning" | "checking" | "active";
  lastMeasuredDate: string | null;
  measuredDays: number;
  alert: ProductionAlert | null;
}

export type DashboardAggregateSuccessEnvelope = ApiSuccessEnvelope<DashboardAggregateData>;

export interface DashboardDemoSeedResponseData {
  dashboard: DashboardAggregateData;
  user?: unknown;
  site?: unknown;
  system?: unknown;
  tariff?: unknown;
  aggregatePayload?: unknown;
}

export type DashboardDemoSeedSuccessEnvelope = ApiSuccessEnvelope<DashboardDemoSeedResponseData>;
