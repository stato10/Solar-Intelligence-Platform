export type UpgradeId = "optimize" | "battery" | "expand";

export interface UpgradeInputs {
  batteryReservePercent: number;
  batteryDegradationPercent: number;
  annualExportCapKwh: number | null;
  smallerBatteryKwh: number;
  smallerBatteryCost: number | null;
  largerBatteryKwh: number;
  largerBatteryCost: number | null;
  systemSizeKw: number;
  annualProductionKwh: number;
  annualConsumptionKwh: number;
  selfConsumptionPercent: number;
  importRate: number;
  exportRate: number;
  shiftableKwh: number;
  batteryKwh: number;
  batteryEfficiencyPercent: number;
  batteryCyclesPercent: number;
  expansionKw: number;
  expansionSelfUsePercent: number;
  optimizationCost: number | null;
  batteryCost: number | null;
  expansionCost: number | null;
}

export interface UpgradeScenario {
  id: UpgradeId;
  annualBenefit: number;
  upfrontCost: number | null;
  paybackYears: number | null;
  tenYearNet: number | null;
  additionalSelfUseKwh: number;
  additionalGenerationKwh: number;
  forgoneExportKwh: number;
  status: "positive" | "no-benefit" | "needs-quote";
}

export interface UpgradeComparison {
  annualCurtailedKwh: number;
  batteryCandidates: { capacityKwh: number; cyclingCapacityKwh: number; result: UpgradeScenario }[];
  bestQuotedBatteryKwh: number | null;
  version: "upgrade-v2";
  annualSolarValue: number;
  annualGridImportKwh: number;
  annualExportKwh: number;
  scenarios: UpgradeScenario[];
  bestFinancialScenario: UpgradeId | "keep";
}

export function isUpgradeComparison(value: unknown): value is UpgradeComparison {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  const finite = (n: unknown) => typeof n === "number" && Number.isFinite(n);
  const nullable = (n: unknown) => n === null || finite(n);
  if (!finite(v.annualCurtailedKwh) || !nullable(v.bestQuotedBatteryKwh)) return false;
  if (!Array.isArray(v.batteryCandidates) || v.batteryCandidates.length !== 3 || !v.batteryCandidates.every(c =>
    c && finite(c.capacityKwh) && finite(c.cyclingCapacityKwh) && c.result?.id === "battery" &&
    finite(c.result.annualBenefit) && nullable(c.result.upfrontCost) && nullable(c.result.paybackYears) &&
    nullable(c.result.tenYearNet) && finite(c.result.additionalSelfUseKwh) && finite(c.result.additionalGenerationKwh) &&
    finite(c.result.forgoneExportKwh) && ["positive", "no-benefit", "needs-quote"].includes(c.result.status))) return false;
  if (v.version !== "upgrade-v2" || !finite(v.annualSolarValue) || !finite(v.annualGridImportKwh) || !finite(v.annualExportKwh)) return false;
  if (!["keep", "optimize", "battery", "expand"].includes(String(v.bestFinancialScenario))) return false;
  if (!Array.isArray(v.scenarios) || v.scenarios.length !== 3) return false;
  return new Set(v.scenarios.map(s => s?.id)).size === 3 && v.scenarios.every((s: unknown) => {
    if (!s || typeof s !== "object") return false;
    const row = s as Record<string, unknown>;
    return ["optimize", "battery", "expand"].includes(String(row.id)) &&
      ["positive", "no-benefit", "needs-quote"].includes(String(row.status)) &&
      finite(row.annualBenefit) && nullable(row.upfrontCost) && nullable(row.paybackYears) &&
      nullable(row.tenYearNet) && finite(row.additionalSelfUseKwh) &&
      finite(row.additionalGenerationKwh) && finite(row.forgoneExportKwh);
  });
}
