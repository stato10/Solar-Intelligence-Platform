/**
 * Batteries, regulatory rules and Battery ROI as the API returns them
 * (ADR-0009). Mirrors `apps/api/src/domain/batteries`, `regulation` and
 * `battery-roi`; keep in sync (contracts are duplicated, TECH_DEBT M4).
 */

export const BATTERY_CHEMISTRIES = ["lfp", "nmc", "nca", "lto", "lead_acid", "sodium_ion", "other"] as const;
export type BatteryChemistry = (typeof BATTERY_CHEMISTRIES)[number];

/** Sources a client may state for a value it types in. */
export const CLIENT_DATA_SOURCES = ["user_input", "installer_report", "manufacturer_spec", "battery_passport"] as const;
export type ClientDataSource = (typeof CLIENT_DATA_SOURCES)[number];
export const CLIENT_RELIABILITY_LEVELS = ["verified", "reported", "estimated"] as const;
export type ClientReliability = (typeof CLIENT_RELIABILITY_LEVELS)[number];

export type DataSource =
  | ClientDataSource
  | "inverter_telemetry"
  | "bms_telemetry"
  | "engine_estimate"
  | "system_default";
export type Reliability = "measured" | "verified" | "reported" | "estimated" | "assumed";

export interface FieldProvenance {
  source: DataSource;
  reliability: Reliability;
  observedAt?: string;
  note?: string;
}

export interface Battery {
  id: string;
  siteId: string;
  label: string | null;
  manufacturer: string | null;
  model: string | null;
  serialNumber: string | null;
  chemistry: BatteryChemistry | null;
  manufacturedAt: string | null;
  installedAt: string | null;
  nominalCapacityKwh: number;
  usableCapacityKwh: number | null;
  nominalVoltageV: number | null;
  maxChargeKw: number | null;
  maxDischargeKw: number | null;
  roundTripEfficiencyPercent: number | null;
  stateOfHealthPercent: number | null;
  stateOfHealthMeasuredAt: string | null;
  cycleCount: number | null;
  firmwareVersion: string | null;
  carbonFootprintKgCo2ePerKwh: number | null;
  recycledContentPercent: number | null;
  warrantyYears: number | null;
  warrantyThroughputMwh: number | null;
  passportUrl: string | null;
  dataAccessLevel: "public" | "restricted" | "private";
  provenance: Record<string, FieldProvenance>;
  createdAt: string;
  updatedAt: string;
}

export type RuleStatus = "draft" | "consultation" | "pending_decision" | "enacted" | "superseded" | "withdrawn";
export type BindingReason =
  | "in_force"
  | "not_enacted"
  | "no_effective_date"
  | "not_yet_effective"
  | "expired"
  | "not_applicable"
  | "applicability_unknown"
  | "other_jurisdiction"
  | "jurisdiction_unknown";

export interface RegulatoryRule {
  code: string;
  jurisdiction: string;
  category: string;
  title: string;
  summary: string | null;
  status: RuleStatus;
  effectiveDate: string | null;
  expiresAt: string | null;
  sourceUrl: string;
  lastReviewedAt: string;
  inForce: boolean;
  inForceReason: BindingReason;
}

export const STREAM_KINDS = [
  "self_consumption",
  "energy_arbitrage",
  "export_avoidance",
  "ancillary_service",
  "capacity_payment",
  "utility_contract",
  "backup_value",
  "premium",
  "feed_in_tariff",
] as const;
export type StreamKind = (typeof STREAM_KINDS)[number];
export type StreamBasis = "energy" | "power" | "fixed";
export const STREAM_WINDOWS = ["all_day", "morning_peak", "midday", "evening_peak", "night"] as const;
export type StreamWindow = (typeof STREAM_WINDOWS)[number];

export interface RevenueStreamRequest {
  id: string;
  kind: StreamKind;
  basis: StreamBasis;
  annualEnergyKwh?: number;
  valuePerKwh?: number;
  committedPowerKw?: number;
  valuePerKwYear?: number;
  annualFixed?: number;
  window?: StreamWindow;
  expectedDispatchHoursPerYear?: number;
  regulatoryRuleCode?: string;
}

export interface BatteryRoiRequest {
  upfrontCost?: number;
  horizonYears?: number;
  discountRatePercent?: number;
  annualDegradationPercent?: number;
  revenueStreams: RevenueStreamRequest[];
}

export interface RoiStreamDecision {
  included: boolean;
  exclusionReason: string | null;
}

export interface RoiStreamResult {
  id: string;
  kind: StreamKind;
  basis: StreamBasis;
  binding: boolean;
  regulatoryRuleCode: string | null;
  annualValueYear1: number;
  bindingCase: RoiStreamDecision;
  scenarioCase: RoiStreamDecision;
}

export interface RoiFinancials {
  annualRevenueYear1: number;
  annualNetworkChargesYear1: number;
  annualNetYear1: number;
  upfrontCost: number | null;
  paybackYears: number | null;
  horizonNet: number | null;
  netPresentValue: number | null;
  projectedThroughputMwh: number;
  warrantyExceededInYear: number | null;
}

export interface RoiCase {
  includedStreamIds: string[];
  doubleCountingCheck: {
    passed: boolean;
    committedEnergyKwh: number;
    deliverableEnergyKwh: number;
    maxPowerKw: number;
    issues: string[];
  };
  financials: RoiFinancials | null;
}

export interface TracedValue {
  value: number | null;
  provenance: FieldProvenance;
  note?: string;
}

export interface BatteryRoiResponse {
  batteryId: string;
  asOf: string;
  inputs: Record<string, TracedValue>;
  asset: { country: string | null; assetType: string; pvCapacityKw: number | null };
  rules: {
    code: string;
    jurisdiction: string;
    status: RuleStatus;
    effectiveDate: string | null;
    binding: boolean;
    reason: BindingReason;
    sourceUrl: string;
  }[];
  result: { streams: RoiStreamResult[]; binding: RoiCase; scenario: RoiCase };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function isBattery(value: unknown): value is Battery {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.siteId === "string" &&
    typeof value.nominalCapacityKwh === "number" &&
    isRecord(value.provenance)
  );
}

export function isRegulatoryRule(value: unknown): value is RegulatoryRule {
  return isRecord(value) && typeof value.code === "string" && typeof value.status === "string" && typeof value.title === "string";
}

function isRoiCase(value: unknown): value is RoiCase {
  return (
    isRecord(value) &&
    Array.isArray(value.includedStreamIds) &&
    isRecord(value.doubleCountingCheck) &&
    (value.financials === null || isRecord(value.financials))
  );
}

export function isBatteryRoiResponse(value: unknown): value is BatteryRoiResponse {
  if (!isRecord(value) || !isRecord(value.result) || !Array.isArray(value.rules) || !isRecord(value.inputs)) return false;
  const result = value.result;
  return Array.isArray(result.streams) && isRoiCase(result.binding) && isRoiCase(result.scenario);
}
