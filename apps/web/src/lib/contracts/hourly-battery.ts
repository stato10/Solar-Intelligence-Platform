export interface HourlyInputs {
  csvText: string; dataKind: "measured" | "synthetic"; capacitiesKwh: number[];
  chargePowerKw: number; dischargePowerKw: number; reservePercent: number;
  efficiencyPercent: number; exportLimitKw: number | null; importRate: number; exportRate: number;
}
export interface HourlyFlow {
  capacityKwh: number; cyclingCapacityKwh: number; endingCyclingEnergyKwh: number;
  importKwh: number; exportKwh: number; curtailedKwh: number; chargedKwh: number;
  deliveredKwh: number; lossKwh: number; netEnergyCost: number;
}
export interface HourlyResult {
  dataQuality: { completeHours: number; missingHours: number; zeroGenerationHours: number; zeroConsumptionHours: number; warnings: string[] };
  comparisonSteps: { fromCapacityKwh: number; toCapacityKwh: number; additionalSavings: number; additionalImportReductionKwh: number }[];
  version: "hourly-battery-v1"; dataKind: "measured" | "synthetic";
  hours: number; start: string; end: string; pvKwh: number; loadKwh: number;
  baseline: HourlyFlow; candidates: (HourlyFlow & { periodSavings: number })[];
}
export function isHourlyResult(value: unknown): value is HourlyResult {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  const finite = (n: unknown) => typeof n === "number" && Number.isFinite(n);
  if (!v.dataQuality || typeof v.dataQuality !== "object") return false;
  const quality = v.dataQuality as Record<string, unknown>;
  if (!["completeHours", "missingHours", "zeroGenerationHours", "zeroConsumptionHours"].every(k => finite(quality[k])) ||
    !Array.isArray(quality.warnings) || !quality.warnings.every(w => typeof w === "string")) return false;
  if (!Array.isArray(v.comparisonSteps) || !v.comparisonSteps.every(s => s && typeof s === "object" &&
    ["fromCapacityKwh", "toCapacityKwh", "additionalSavings", "additionalImportReductionKwh"].every(k => finite(s[k])))) return false;
  const flow = (f: unknown) => {
    if (!f || typeof f !== "object") return false;
    const r = f as Record<string, unknown>;
    return ["capacityKwh", "cyclingCapacityKwh", "endingCyclingEnergyKwh", "importKwh", "exportKwh", "curtailedKwh", "chargedKwh", "deliveredKwh", "lossKwh", "netEnergyCost"].every(k => finite(r[k]));
  };
  return v.version === "hourly-battery-v1" && ["measured", "synthetic"].includes(String(v.dataKind)) &&
    finite(v.hours) && finite(v.pvKwh) && finite(v.loadKwh) && typeof v.start === "string" && typeof v.end === "string" &&
    flow(v.baseline) && Array.isArray(v.candidates) && v.candidates.length === 3 && v.candidates.every(c => flow(c) && finite(c.periodSavings));
}
