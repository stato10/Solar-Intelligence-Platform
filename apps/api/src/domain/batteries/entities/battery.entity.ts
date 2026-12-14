import type { ProvenanceMap } from "../../../common/provenance";
import type { BatteryChemistry, DataAccessLevel } from "../dto/battery-fields.dto";

/** Battery Passport fields (ADR-0009). Absent = unknown. */
export interface BatteryValues {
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
  dataAccessLevel: DataAccessLevel;
}

export interface BatteryEntity extends BatteryValues {
  id: string;
  siteId: string;
  provenance: ProvenanceMap;
  createdAt: string;
  updatedAt: string;
}

/** Fields that carry provenance: every data field except labels and settings. */
export const BATTERY_PROVENANCE_FIELDS = [
  "manufacturer",
  "model",
  "serialNumber",
  "chemistry",
  "manufacturedAt",
  "installedAt",
  "nominalCapacityKwh",
  "usableCapacityKwh",
  "nominalVoltageV",
  "maxChargeKw",
  "maxDischargeKw",
  "roundTripEfficiencyPercent",
  "stateOfHealthPercent",
  "stateOfHealthMeasuredAt",
  "cycleCount",
  "firmwareVersion",
  "carbonFootprintKgCo2ePerKwh",
  "recycledContentPercent",
  "warrantyYears",
  "warrantyThroughputMwh",
  "passportUrl"
] as const satisfies readonly (keyof BatteryValues)[];

export type BatteryProvenanceField = (typeof BATTERY_PROVENANCE_FIELDS)[number];

export const BATTERY_DATE_FIELDS = ["manufacturedAt", "installedAt", "stateOfHealthMeasuredAt"] as const;
