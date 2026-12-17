import type { Battery, BatteryChemistry, ClientDataSource, ClientReliability } from "@/lib/contracts/batteries";

/**
 * Battery form <-> API payload (ADR-0009). Pure, so it is tested without a
 * browser. Values are strings while typed; the payload carries numbers,
 * nulls for cleared fields (update only) and per-field provenance.
 */

export type NumberField =
  | "nominalCapacityKwh"
  | "usableCapacityKwh"
  | "maxChargeKw"
  | "maxDischargeKw"
  | "roundTripEfficiencyPercent"
  | "stateOfHealthPercent"
  | "cycleCount"
  | "warrantyYears"
  | "warrantyThroughputMwh";
export type TextField = "label" | "manufacturer" | "model" | "passportUrl";
export type DateField = "installedAt" | "stateOfHealthMeasuredAt";

export interface BatteryDraft extends Record<NumberField | TextField | DateField, string> {
  chemistry: BatteryChemistry | "";
  /** Where the specifications (capacity, power, chemistry, warranty) come from. */
  specSource: ClientDataSource;
  /** Where the state of health and cycle count come from. */
  healthSource: ClientDataSource;
}

/** [min, max, integer] mirroring the API's DTO bounds. */
const NUMBER_RULES: Record<NumberField, [number, number, boolean]> = {
  nominalCapacityKwh: [0.01, 1_000_000, false],
  usableCapacityKwh: [0.01, 1_000_000, false],
  maxChargeKw: [0.01, 1_000_000, false],
  maxDischargeKw: [0.01, 1_000_000, false],
  roundTripEfficiencyPercent: [1, 100, false],
  stateOfHealthPercent: [0, 100, false],
  cycleCount: [0, 1_000_000, true],
  warrantyYears: [0, 50, true],
  warrantyThroughputMwh: [0.001, 10_000_000, false],
};
const TEXT_LIMITS: Record<TextField, number> = { label: 80, manufacturer: 120, model: 120, passportUrl: 2048 };
const NUMBER_FIELDS = Object.keys(NUMBER_RULES) as NumberField[];
const TEXT_FIELDS = Object.keys(TEXT_LIMITS) as TextField[];
const DATE_FIELDS: DateField[] = ["installedAt", "stateOfHealthMeasuredAt"];
const HEALTH_FIELDS = new Set<string>(["stateOfHealthPercent", "stateOfHealthMeasuredAt", "cycleCount"]);
/** Labels and links describe nothing measured, so they carry no provenance. */
const NO_PROVENANCE = new Set<string>(["label"]);

export const SOURCE_LABELS: Record<ClientDataSource, string> = {
  user_input: "My own estimate",
  installer_report: "Installer report",
  manufacturer_spec: "Manufacturer datasheet",
  battery_passport: "Battery passport",
};

/** How far a stated source is trusted; never more than the client may claim. */
export const SOURCE_RELIABILITY: Record<ClientDataSource, ClientReliability> = {
  user_input: "estimated",
  installer_report: "reported",
  manufacturer_spec: "reported",
  battery_passport: "verified",
};

export function emptyBatteryDraft(): BatteryDraft {
  const draft = { chemistry: "", specSource: "manufacturer_spec", healthSource: "installer_report" } as BatteryDraft;
  for (const field of [...NUMBER_FIELDS, ...TEXT_FIELDS, ...DATE_FIELDS]) draft[field] = "";
  return draft;
}

const sourceOf = (battery: Battery, fields: string[], fallback: ClientDataSource): ClientDataSource => {
  for (const field of fields) {
    const source = battery.provenance[field]?.source;
    if (source === "user_input" || source === "installer_report" || source === "manufacturer_spec" || source === "battery_passport") {
      return source;
    }
  }
  return fallback;
};

export function batteryToDraft(battery: Battery): BatteryDraft {
  const draft = emptyBatteryDraft();
  for (const field of NUMBER_FIELDS) draft[field] = battery[field] === null ? "" : String(battery[field]);
  for (const field of TEXT_FIELDS) draft[field] = battery[field] ?? "";
  for (const field of DATE_FIELDS) draft[field] = battery[field]?.slice(0, 10) ?? "";
  draft.chemistry = battery.chemistry ?? "";
  draft.specSource = sourceOf(battery, ["nominalCapacityKwh", "usableCapacityKwh", "chemistry"], "manufacturer_spec");
  draft.healthSource = sourceOf(battery, ["stateOfHealthPercent", "cycleCount"], "installer_report");
  return draft;
}

export type BatteryPayload = Record<string, unknown> & { provenance: Record<string, unknown> };

export interface ParsedBatteryDraft {
  payload: BatteryPayload | null;
  errors: Partial<Record<keyof BatteryDraft, string>>;
}

const isCalendarDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

/**
 * Build the create (mode "create": empty fields left out) or update payload
 * (mode "update": empty fields sent as null to clear them).
 *
 * On update, pass the draft the form started from: provenance is sent only for
 * a field whose value changed or whose group source the owner changed, so an
 * edit never re-describes values it did not touch (e.g. downgrade a measured
 * or passport value to the form's default source).
 */
export function parseBatteryDraft(
  draft: BatteryDraft,
  mode: "create" | "update",
  today: string,
  original?: BatteryDraft,
): ParsedBatteryDraft {
  const errors: ParsedBatteryDraft["errors"] = {};
  const payload: BatteryPayload = { provenance: {} };
  const untouched = (field: string) => {
    if (mode !== "update" || !original) return false;
    const sourceKey = HEALTH_FIELDS.has(field) ? "healthSource" : "specSource";
    const key = field as keyof BatteryDraft;
    return draft[key].trim() === original[key].trim() && draft[sourceKey] === original[sourceKey];
  };
  const set = (field: string, value: unknown) => {
    if (value === null && mode === "create") return;
    payload[field] = value;
    if (value === null || NO_PROVENANCE.has(field) || untouched(field)) return;
    const source = HEALTH_FIELDS.has(field) ? draft.healthSource : draft.specSource;
    const entry: Record<string, string> = { source, reliability: SOURCE_RELIABILITY[source] };
    if (HEALTH_FIELDS.has(field) && draft.stateOfHealthMeasuredAt && isCalendarDate(draft.stateOfHealthMeasuredAt)) {
      entry.observedAt = `${draft.stateOfHealthMeasuredAt}T00:00:00.000Z`;
    }
    payload.provenance[field] = entry;
  };

  for (const field of NUMBER_FIELDS) {
    const raw = draft[field].trim();
    if (raw === "") {
      if (field === "nominalCapacityKwh") errors[field] = "Enter the battery's capacity.";
      else set(field, null);
      continue;
    }
    const value = Number(raw);
    const [min, max, integer] = NUMBER_RULES[field];
    if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
      errors[field] = `Enter ${integer ? "a whole number" : "a number"} from ${min} to ${max}.`;
      continue;
    }
    set(field, value);
  }
  for (const field of TEXT_FIELDS) {
    const value = draft[field].trim();
    if (value.length > TEXT_LIMITS[field]) errors[field] = `At most ${TEXT_LIMITS[field]} characters.`;
    else if (field === "passportUrl" && value && !/^https:\/\/[^\s]+$/i.test(value)) errors[field] = "Use an https:// link.";
    else set(field, value || null);
  }
  for (const field of DATE_FIELDS) {
    const value = draft[field].trim();
    if (!value) set(field, null);
    else if (!isCalendarDate(value) || value > today) errors[field] = "Enter a date that is not in the future.";
    else set(field, `${value}T00:00:00.000Z`);
  }
  set("chemistry", draft.chemistry || null);

  const usable = Number(draft.usableCapacityKwh);
  const nominal = Number(draft.nominalCapacityKwh);
  if (draft.usableCapacityKwh.trim() && !errors.usableCapacityKwh && !errors.nominalCapacityKwh && usable > nominal) {
    errors.usableCapacityKwh = "Usable capacity cannot exceed the nominal capacity.";
  }
  return { payload: Object.keys(errors).length > 0 ? null : payload, errors };
}

const CHEMISTRY_LABELS: Record<string, string> = {
  lfp: "LFP (lithium iron phosphate)",
  nmc: "NMC",
  nca: "NCA",
  lto: "LTO",
  lead_acid: "Lead-acid",
  sodium_ion: "Sodium-ion",
  other: "Other",
};
export const CHEMISTRY_OPTIONS = Object.entries(CHEMISTRY_LABELS).map(([value, label]) => ({ value, label }));

export function batteryTitle(battery: Pick<Battery, "label" | "manufacturer" | "model" | "nominalCapacityKwh">): string {
  return battery.label || [battery.manufacturer, battery.model].filter(Boolean).join(" ") || `${formatNumber(battery.nominalCapacityKwh)} kWh battery`;
}

const formatNumber = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(value < 10 ? 2 : 1).replace(/\.?0+$/, ""));

export interface BatteryFact {
  label: string;
  /** "—" when not recorded. */
  value: string;
  /** A short second line, e.g. "9.5 kWh usable". */
  detail?: string;
}

const num = (value: number | null, unit: string) => (value === null ? "—" : `${formatNumber(value)} ${unit}`);

const NOT_SET = "Add it with Edit";

/** The three values an owner looks for first; a missing one says how to add it. */
export function batteryKeyFacts(battery: Battery): BatteryFact[] {
  const power = battery.maxDischargeKw ?? battery.maxChargeKw;
  return [
    {
      label: "Capacity",
      value: num(battery.nominalCapacityKwh, "kWh"),
      detail: battery.usableCapacityKwh !== null ? `${formatNumber(battery.usableCapacityKwh)} kWh usable` : undefined,
    },
    power === null ? { label: "Power", value: "Not set", detail: NOT_SET } : { label: "Power", value: num(power, "kW") },
    battery.stateOfHealthPercent === null
      ? { label: "Health", value: "Not set", detail: NOT_SET }
      : { label: "Health", value: num(battery.stateOfHealthPercent, "%"), detail: battery.cycleCount !== null ? `${battery.cycleCount} cycles` : undefined },
  ];
}

/** Everything else, shown under "More details" (only recorded values). */
export function batteryMoreFacts(battery: Battery): BatteryFact[] {
  const warranty = [
    battery.warrantyYears !== null ? `${battery.warrantyYears} years` : null,
    battery.warrantyThroughputMwh !== null ? `${formatNumber(battery.warrantyThroughputMwh)} MWh` : null,
  ].filter(Boolean).join(" or ");
  const facts: BatteryFact[] = [
    { label: "Chemistry", value: battery.chemistry ? CHEMISTRY_LABELS[battery.chemistry] ?? battery.chemistry : "—" },
    { label: "Round-trip efficiency", value: num(battery.roundTripEfficiencyPercent, "%") },
    { label: "Warranty", value: warranty || "—" },
    { label: "Installed", value: battery.installedAt ? battery.installedAt.slice(0, 10) : "—" },
  ];
  return facts.filter((fact) => fact.value !== "—");
}

export type SourceTone = "trusted" | "reported" | "estimate";
export interface SourceLine {
  label: string;
  text: string;
  tone: SourceTone;
}

const SOURCE_PLAIN: Record<string, string> = {
  battery_passport: "battery passport",
  manufacturer_spec: "manufacturer datasheet",
  installer_report: "installer",
  user_input: "your own estimate",
  inverter_telemetry: "inverter readings",
  bms_telemetry: "battery readings",
  engine_estimate: "our calculation",
  system_default: "a default value",
};
const toneOf = (reliability: string): SourceTone =>
  reliability === "measured" || reliability === "verified" ? "trusted" : reliability === "reported" ? "reported" : "estimate";

/** One line per group ("Specs from the battery passport") instead of a tag on every value. */
export function batterySources(battery: Battery): SourceLine[] {
  const lines: SourceLine[] = [];
  const describe = (source: string) => (source === "user_input" ? SOURCE_PLAIN.user_input : `from the ${SOURCE_PLAIN[source] ?? source}`);
  const spec = battery.provenance.nominalCapacityKwh;
  if (spec) lines.push({ label: "Specs", text: describe(spec.source), tone: toneOf(spec.reliability) });
  const health = battery.stateOfHealthPercent !== null ? battery.provenance.stateOfHealthPercent : undefined;
  if (health) lines.push({ label: "Health", text: describe(health.source), tone: toneOf(health.reliability) });
  return lines;
}
