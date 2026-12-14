import {
  mergeProvenance,
  parseClientProvenance,
  ProvenanceError,
  type ProvenanceMap
} from "../../common/provenance";
import type { BatteryFieldsDto } from "./dto/battery-fields.dto";
import {
  BATTERY_DATE_FIELDS,
  BATTERY_PROVENANCE_FIELDS,
  type BatteryValues
} from "./entities/battery.entity";
import type { BatteryWrite } from "./repositories/batteries.repository";

export class BatteryValidationError extends Error {}

export type BatteryPatch = BatteryFieldsDto & { nominalCapacityKwh?: number };

const EMPTY_VALUES: Omit<BatteryValues, "nominalCapacityKwh"> = {
  label: null,
  manufacturer: null,
  model: null,
  serialNumber: null,
  chemistry: null,
  manufacturedAt: null,
  installedAt: null,
  usableCapacityKwh: null,
  nominalVoltageV: null,
  maxChargeKw: null,
  maxDischargeKw: null,
  roundTripEfficiencyPercent: null,
  stateOfHealthPercent: null,
  stateOfHealthMeasuredAt: null,
  cycleCount: null,
  firmwareVersion: null,
  carbonFootprintKgCo2ePerKwh: null,
  recycledContentPercent: null,
  warrantyYears: null,
  warrantyThroughputMwh: null,
  passportUrl: null,
  dataAccessLevel: "private"
};

const VALUE_KEYS = [...Object.keys(EMPTY_VALUES), "nominalCapacityKwh"] as (keyof BatteryValues)[];

function setValue<K extends keyof BatteryValues>(target: BatteryValues, key: K, value: BatteryValues[K]) {
  target[key] = value;
}

/** Only the value columns: never id, siteId or timestamps, so `@updatedAt` still moves. */
function pickValues(source: BatteryValues): BatteryValues {
  const values = { ...EMPTY_VALUES, nominalCapacityKwh: source.nominalCapacityKwh };
  for (const key of VALUE_KEYS) setValue(values, key, source[key]);
  return values;
}

const DATE_KEYS: readonly string[] = BATTERY_DATE_FIELDS;

function sameValue(key: keyof BatteryValues, stored: unknown, next: unknown): boolean {
  if (DATE_KEYS.includes(key) && typeof stored === "string" && typeof next === "string") {
    return new Date(stored).getTime() === new Date(next).getTime();
  }
  return stored === next;
}

/**
 * Applies a create/update payload to the stored values (none on create) and
 * returns the complete row to write, with provenance. Pure: `now` is passed in.
 */
export function applyBatteryChanges(
  existing: (BatteryValues & { provenance: ProvenanceMap }) | null,
  patch: BatteryPatch,
  now: Date
): BatteryWrite {
  const values: BatteryValues = existing
    ? pickValues(existing)
    : { ...EMPTY_VALUES, nominalCapacityKwh: Number.NaN };
  const changed: string[] = [];
  const cleared: string[] = [];

  for (const key of VALUE_KEYS) {
    const value = patch[key as keyof BatteryPatch];
    if (value === undefined) continue;
    // Re-sending a stored value keeps its provenance (e.g. a form that PATCHes every field).
    if (existing && sameValue(key, existing[key], value)) continue;
    if (value === null) {
      if (key === "dataAccessLevel") throw new BatteryValidationError("dataAccessLevel cannot be null");
      cleared.push(key);
    } else {
      changed.push(key);
    }
    setValue(values, key, value as BatteryValues[typeof key]);
  }
  if (!Number.isFinite(values.nominalCapacityKwh)) {
    throw new BatteryValidationError("nominalCapacityKwh is required");
  }

  const dates: Record<string, Date | null> = {};
  for (const key of BATTERY_DATE_FIELDS) {
    const raw = values[key];
    const date = raw === null ? null : new Date(raw);
    if (date && date.getTime() > now.getTime()) {
      throw new BatteryValidationError(`${key} cannot be in the future`);
    }
    dates[key] = date;
  }
  if (dates.manufacturedAt && dates.installedAt && dates.manufacturedAt > dates.installedAt) {
    throw new BatteryValidationError("installedAt cannot be before manufacturedAt");
  }
  if (values.usableCapacityKwh !== null && values.usableCapacityKwh > values.nominalCapacityKwh) {
    throw new BatteryValidationError("usableCapacityKwh cannot exceed nominalCapacityKwh");
  }

  let explicit: ProvenanceMap;
  try {
    explicit = parseClientProvenance(patch.provenance, BATTERY_PROVENANCE_FIELDS, now);
  } catch (error) {
    if (error instanceof ProvenanceError) throw new BatteryValidationError(error.message);
    throw error;
  }
  const provenanceFields: readonly string[] = BATTERY_PROVENANCE_FIELDS;
  const provenance = mergeProvenance({
    existing: existing?.provenance ?? {},
    explicit,
    changedFields: changed.filter((f) => provenanceFields.includes(f)),
    clearedFields: cleared,
    now
  });
  for (const field of Object.keys(provenance)) {
    if (values[field as keyof BatteryValues] === null) {
      throw new BatteryValidationError(`provenance.${field} describes a field that has no value`);
    }
  }

  return {
    ...values,
    manufacturedAt: dates.manufacturedAt,
    installedAt: dates.installedAt,
    stateOfHealthMeasuredAt: dates.stateOfHealthMeasuredAt,
    provenance
  };
}
