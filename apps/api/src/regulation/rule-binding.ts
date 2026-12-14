/**
 * When a regulatory rule may change a binding calculation (ADR-0009).
 * Pure: the caller passes the time.
 */

export const RULE_STATUSES = ["draft", "consultation", "pending_decision", "enacted", "superseded", "withdrawn"] as const;
export type RuleStatus = (typeof RULE_STATUSES)[number];

export const ASSET_TYPES = ["pv", "wind", "storage", "pv_plus_storage"] as const;
export type AssetType = (typeof ASSET_TYPES)[number];
export const SEGMENTS = ["residential", "ci", "utility"] as const;
export type Segment = (typeof SEGMENTS)[number];

export interface ApplicabilityThreshold {
  minCapacityKw?: number;
  maxCapacityKw?: number;
  /** Exclusive: applies to storage strictly above this size (EU: "above 2 kWh"). */
  storageKwhAbove?: number;
  minVoltageKv?: number;
  assetTypes?: AssetType[];
  segments?: Segment[];
}

/** What we know about the asset a rule is checked against. Missing = unknown. */
export interface AssetProfile {
  /** ISO 3166-1 alpha-2 of the site. Missing = unknown, which never binds. */
  country?: string;
  assetType: AssetType;
  segment?: Segment;
  capacityKw?: number;
  storageKwh?: number;
  connectionVoltageKv?: number;
}

export interface RuleForBinding {
  jurisdiction: string;
  status: RuleStatus;
  effectiveDate: Date | null;
  expiresAt: Date | null;
  applicabilityThreshold: ApplicabilityThreshold | null;
}

export type Applicability = "applies" | "not_applicable" | "unknown";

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

export interface BindingResult {
  binding: boolean;
  reason: BindingReason;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finite(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function listOf<T extends string>(allowed: readonly T[], value: unknown): T[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((v): v is T => typeof v === "string" && (allowed as readonly string[]).includes(v));
}

/** Reads a threshold stored as JSON; unknown keys and bad values are dropped. */
export function readThreshold(stored: unknown): ApplicabilityThreshold | null {
  if (!isRecord(stored)) return null;
  const t: ApplicabilityThreshold = {
    minCapacityKw: finite(stored.minCapacityKw),
    maxCapacityKw: finite(stored.maxCapacityKw),
    storageKwhAbove: finite(stored.storageKwhAbove),
    minVoltageKv: finite(stored.minVoltageKv),
    assetTypes: listOf(ASSET_TYPES, stored.assetTypes),
    segments: listOf(SEGMENTS, stored.segments)
  };
  return Object.fromEntries(Object.entries(t).filter(([, v]) => v !== undefined)) as ApplicabilityThreshold;
}

/**
 * Every criterion in the threshold must hold. A criterion the asset has no
 * value for makes the result "unknown", which is never binding.
 */
export function checkApplicability(threshold: ApplicabilityThreshold | null, asset: AssetProfile): Applicability {
  if (!threshold) return "applies";
  let unknown = false;
  const check = (actual: number | undefined, test: (v: number) => boolean) => {
    if (actual === undefined) unknown = true;
    else if (!test(actual)) return false;
    return true;
  };
  if (threshold.assetTypes && !threshold.assetTypes.includes(asset.assetType)) return "not_applicable";
  if (threshold.segments) {
    if (asset.segment === undefined) unknown = true;
    else if (!threshold.segments.includes(asset.segment)) return "not_applicable";
  }
  const { minCapacityKw, maxCapacityKw, storageKwhAbove, minVoltageKv } = threshold;
  if (minCapacityKw !== undefined && !check(asset.capacityKw, (v) => v >= minCapacityKw)) return "not_applicable";
  if (maxCapacityKw !== undefined && !check(asset.capacityKw, (v) => v <= maxCapacityKw)) return "not_applicable";
  if (storageKwhAbove !== undefined && !check(asset.storageKwh, (v) => v > storageKwhAbove)) return "not_applicable";
  if (minVoltageKv !== undefined && !check(asset.connectionVoltageKv, (v) => v >= minVoltageKv)) return "not_applicable";
  return unknown ? "unknown" : "applies";
}

/** EU member states (ISO 3166-1 alpha-2), for rules with jurisdiction "EU". */
export const EU_MEMBER_STATES: readonly string[] = [
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE",
  "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"
];

/**
 * Whether a rule's jurisdiction covers the asset's country. A subdivision
 * rule (e.g. US-CA) is "unknown" for a matching country, because we do not
 * store subdivisions yet.
 */
export function checkJurisdiction(jurisdiction: string, country: string | undefined): Applicability {
  if (country === undefined) return "unknown";
  const [ruleCountry, subdivision] = jurisdiction.toUpperCase().split("-");
  const upper = country.toUpperCase();
  const matches = ruleCountry === "EU" ? EU_MEMBER_STATES.includes(upper) : ruleCountry === upper;
  if (!matches) return "not_applicable";
  return subdivision ? "unknown" : "applies";
}

/** Whether the rule is in force at `asOf`, ignoring the asset. */
export function inForce(rule: Omit<RuleForBinding, "applicabilityThreshold" | "jurisdiction">, asOf: Date): BindingResult {
  if (rule.status !== "enacted") return { binding: false, reason: "not_enacted" };
  if (!rule.effectiveDate) return { binding: false, reason: "no_effective_date" };
  if (rule.effectiveDate.getTime() > asOf.getTime()) return { binding: false, reason: "not_yet_effective" };
  if (rule.expiresAt && rule.expiresAt.getTime() <= asOf.getTime()) return { binding: false, reason: "expired" };
  return { binding: true, reason: "in_force" };
}

/** Binding = in force at `asOf`, in the asset's jurisdiction, and known to apply to the asset. */
export function bindingFor(rule: RuleForBinding, asset: AssetProfile, asOf: Date): BindingResult {
  const force = inForce(rule, asOf);
  if (!force.binding) return force;
  const jurisdiction = checkJurisdiction(rule.jurisdiction, asset.country);
  if (jurisdiction === "not_applicable") return { binding: false, reason: "other_jurisdiction" };
  if (jurisdiction === "unknown") return { binding: false, reason: "jurisdiction_unknown" };
  const applicability = checkApplicability(rule.applicabilityThreshold, asset);
  if (applicability === "not_applicable") return { binding: false, reason: "not_applicable" };
  if (applicability === "unknown") return { binding: false, reason: "applicability_unknown" };
  return force;
}
