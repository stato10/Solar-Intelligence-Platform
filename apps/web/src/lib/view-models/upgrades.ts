import type { UpgradeId, UpgradeInputs } from "../contracts/upgrades";

export const UPGRADE_OPTIONS: Record<UpgradeId, { title: string; subtitle: string; checks: string[] }> = {
  optimize: {
    title: "Use more of your solar",
    subtitle: "Move flexible loads into your solar hours.",
    checks: ["Identify loads you can safely move to daytime.", "Check appliance scheduling and control compatibility.", "Measure daytime surplus before buying a controller."],
  },
  battery: {
    title: "Add battery storage",
    subtitle: "Keep daytime energy for when you need it later.",
    checks: ["Confirm inverter compatibility and AC / DC coupling with an installer.", "Match usable capacity to interval export and evening demand.", "Confirm backup hardware, warranty, installation, and replacement costs."],
  },
  expand: {
    title: "Expand your panels",
    subtitle: "Explore more generation from available roof space.",
    checks: ["Verify roof space, shading, structure, and permission requirements.", "Check inverter headroom, string design, and grid export limits.", "Get a site-specific yield forecast and an installed-cost quote."],
  },
};

export interface UpgradeField {
  key: keyof UpgradeInputs;
  label: string;
  unit: string;
  min: number;
  max: number;
  optional?: boolean;
}

export const BASE_FIELDS: UpgradeField[] = [
  { key: "systemSizeKw", label: "Installed system", unit: "kW", min: 0.001, max: 1000 },
  { key: "annualProductionKwh", label: "Solar generated / year", unit: "kWh", min: 0, max: 2_000_000 },
  { key: "annualConsumptionKwh", label: "Home consumption / year", unit: "kWh", min: 0, max: 2_000_000 },
  { key: "selfConsumptionPercent", label: "Solar used directly at home", unit: "% of generation", min: 0, max: 100 },
  { key: "importRate", label: "Electricity import rate", unit: "/ kWh", min: 0, max: 1000 },
  { key: "exportRate", label: "Solar export credit", unit: "/ kWh", min: 0, max: 1000 },
];

export const SCENARIO_FIELDS: UpgradeField[] = [
  { key: "annualExportCapKwh", label: "Annual export allowance (blank = unlimited; 0 = no export)", unit: "kWh / year", min: 0, max: 2_000_000, optional: true },
  { key: "batteryReservePercent", label: "Battery capacity reserved for backup", unit: "%", min: 0, max: 100 },
  { key: "batteryDegradationPercent", label: "Annual battery capacity loss", unit: "% / year", min: 0, max: 20 },
  { key: "smallerBatteryKwh", label: "Alternative A capacity", unit: "usable kWh", min: 0.001, max: 1000 },
  { key: "smallerBatteryCost", label: "Alternative A installed cost", unit: "currency", min: 0, max: 1_000_000_000, optional: true },
  { key: "largerBatteryKwh", label: "Alternative B capacity", unit: "usable kWh", min: 0.001, max: 1000 },
  { key: "largerBatteryCost", label: "Alternative B installed cost", unit: "currency", min: 0, max: 1_000_000_000, optional: true },
  { key: "shiftableKwh", label: "Annual demand you can move to solar hours", unit: "kWh", min: 0, max: 2_000_000 },
  { key: "optimizationCost", label: "Scheduling / control installed cost", unit: "currency", min: 0, max: 1_000_000_000, optional: true },
  { key: "batteryKwh", label: "Usable battery capacity", unit: "kWh", min: 0, max: 1000 },
  { key: "batteryEfficiencyPercent", label: "Battery round-trip efficiency", unit: "%", min: 0.001, max: 100 },
  { key: "batteryCyclesPercent", label: "Full-cycle equivalent days", unit: "% of year", min: 0, max: 100 },
  { key: "batteryCost", label: "Battery installed cost", unit: "currency", min: 0, max: 1_000_000_000, optional: true },
  { key: "expansionKw", label: "Additional panel capacity", unit: "kW", min: 0, max: 1000 },
  { key: "expansionSelfUsePercent", label: "New generation used at home", unit: "%", min: 0, max: 100 },
  { key: "expansionCost", label: "Panel expansion installed cost", unit: "currency", min: 0, max: 1_000_000_000, optional: true },
];

export const ALL_UPGRADE_FIELDS = [...BASE_FIELDS, ...SCENARIO_FIELDS];
export type UpgradeDraft = Record<keyof UpgradeInputs, string>;

export function exampleDraft(currency: string): UpgradeDraft {
  return {
    batteryReservePercent: "0", batteryDegradationPercent: "0", annualExportCapKwh: "",
    smallerBatteryKwh: "5", smallerBatteryCost: "", largerBatteryKwh: "15", largerBatteryCost: "",
    systemSizeKw: "8", annualProductionKwh: "12000", annualConsumptionKwh: "10000",
    selfConsumptionPercent: "40", importRate: currency === "ILS" ? "0.64" : "",
    exportRate: currency === "ILS" ? "0.20" : "", shiftableKwh: "1500", batteryKwh: "10",
    batteryEfficiencyPercent: "90", batteryCyclesPercent: "80", expansionKw: "3",
    expansionSelfUsePercent: "35", optimizationCost: "", batteryCost: "", expansionCost: "",
  };
}

/**
 * Whether a saved self-use share works with the example energy figures. More solar
 * used at home than the home consumes is refused, so the owner must first enter
 * their own yearly figures.
 */
export function fitsExampleEnergy(selfUsePercent: number): boolean {
  const { annualProductionKwh, annualConsumptionKwh } = exampleDraft("ILS");
  return (Number(annualProductionKwh) * selfUsePercent) / 100 <= Number(annualConsumptionKwh);
}

export function parseUpgradeDraft(draft: UpgradeDraft): { inputs: UpgradeInputs; error?: never } | { error: string; inputs?: never } {
  const values: Partial<Record<keyof UpgradeInputs, number | null>> = {};
  for (const field of ALL_UPGRADE_FIELDS) {
    const text = draft[field.key];
    if (typeof text !== "string") return { error: "This draft is invalid. Reset it and enter your system details." };
    if (!text.trim()) {
      if (field.optional) { values[field.key] = null; continue; }
      return { error: `Enter ${field.label.toLowerCase()}.` };
    }
    const n = Number(text);
    if (!Number.isFinite(n) || n < field.min || n > field.max) return { error: `${field.label} must be between ${field.min} and ${field.max}.` };
    values[field.key] = n;
  }
  return { inputs: values as UpgradeInputs };
}
