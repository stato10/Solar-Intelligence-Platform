import { ASSUMED_DEFAULT, provenanceOf, type FieldProvenance } from "../common/provenance";
import type { BatteryEntity } from "../domain/batteries/entities/battery.entity";
import type { BatteryRoiRequestDto } from "./battery-roi.dto";

export const DEFAULT_EFFICIENCY_PERCENT = 90;
export const DEFAULT_C_RATE = 0.5;
export const DEFAULT_DEGRADATION_PERCENT = 2;
export const DEFAULT_CYCLES_PER_YEAR = 365;

const ESTIMATE: FieldProvenance = { source: "engine_estimate", reliability: "estimated" };
const REQUEST: FieldProvenance = { source: "user_input", reliability: "reported" };

export interface TracedValue {
  value: number | null;
  provenance: FieldProvenance;
  note?: string;
}

export interface EngineBatteryLimits {
  usableCapacityKwh: number;
  maxPowerKw: number;
  roundTripEfficiencyPercent: number;
  stateOfHealthPercent: number;
  annualDegradationPercent: number;
  maxCyclesPerYear: number;
  warrantyThroughputMwh: number | null;
  throughputToDateMwh: number;
}

/**
 * Battery limits for the ROI engine, loaded from the stored battery, never
 * from the request. Every value says where it came from; gaps are filled
 * with documented defaults marked `system_default / assumed`.
 */
export function buildBatteryLimits(
  battery: BatteryEntity,
  request: Pick<BatteryRoiRequestDto, "annualDegradationPercent" | "maxCyclesPerYear">
): { limits: EngineBatteryLimits; inputs: Record<keyof EngineBatteryLimits, TracedValue> } {
  const p = battery.provenance;
  const usable = battery.usableCapacityKwh ?? battery.nominalCapacityKwh;
  const usableTrace: TracedValue =
    battery.usableCapacityKwh !== null
      ? { value: usable, provenance: provenanceOf(p, "usableCapacityKwh", true) }
      : { value: usable, provenance: ESTIMATE, note: "usable capacity not set; nominal capacity used" };

  const powers = [battery.maxChargeKw, battery.maxDischargeKw].filter((v): v is number => v !== null);
  const power = powers.length > 0 ? Math.min(...powers) : usable * DEFAULT_C_RATE;
  const powerField = battery.maxDischargeKw !== null && power === battery.maxDischargeKw ? "maxDischargeKw" : "maxChargeKw";
  const powerTrace: TracedValue =
    powers.length > 0
      ? { value: power, provenance: provenanceOf(p, powerField, true) }
      : { value: power, provenance: ASSUMED_DEFAULT, note: `no power rating; ${DEFAULT_C_RATE}C assumed` };

  const efficiency = battery.roundTripEfficiencyPercent ?? DEFAULT_EFFICIENCY_PERCENT;
  const soh = battery.stateOfHealthPercent && battery.stateOfHealthPercent > 0 ? battery.stateOfHealthPercent : null;
  const throughput = battery.cycleCount !== null ? (battery.cycleCount * usable) / 1000 : 0;

  const limits: EngineBatteryLimits = {
    usableCapacityKwh: usable,
    maxPowerKw: power,
    roundTripEfficiencyPercent: efficiency,
    stateOfHealthPercent: soh ?? 100,
    annualDegradationPercent: request.annualDegradationPercent ?? DEFAULT_DEGRADATION_PERCENT,
    maxCyclesPerYear: request.maxCyclesPerYear ?? DEFAULT_CYCLES_PER_YEAR,
    warrantyThroughputMwh: battery.warrantyThroughputMwh,
    throughputToDateMwh: throughput
  };
  const inputs: Record<keyof EngineBatteryLimits, TracedValue> = {
    usableCapacityKwh: usableTrace,
    maxPowerKw: powerTrace,
    roundTripEfficiencyPercent: {
      value: efficiency,
      provenance: provenanceOf(p, "roundTripEfficiencyPercent", battery.roundTripEfficiencyPercent !== null)
    },
    stateOfHealthPercent: { value: limits.stateOfHealthPercent, provenance: provenanceOf(p, "stateOfHealthPercent", soh !== null) },
    annualDegradationPercent: {
      value: limits.annualDegradationPercent,
      provenance: request.annualDegradationPercent !== undefined ? REQUEST : ASSUMED_DEFAULT
    },
    maxCyclesPerYear: {
      value: limits.maxCyclesPerYear,
      provenance: request.maxCyclesPerYear !== undefined ? REQUEST : ASSUMED_DEFAULT
    },
    warrantyThroughputMwh: {
      value: battery.warrantyThroughputMwh,
      provenance: provenanceOf(p, "warrantyThroughputMwh", battery.warrantyThroughputMwh !== null)
    },
    throughputToDateMwh:
      battery.cycleCount !== null
        ? { value: throughput, provenance: ESTIMATE, note: "cycleCount x usable capacity" }
        : { value: 0, provenance: ASSUMED_DEFAULT, note: "cycle count unknown" }
  };
  return { limits, inputs };
}

/** Validates mutual-exclusivity groups sent as JSON. Returns an error message or the groups. */
export function readExclusivityGroups(raw: unknown[] | undefined, streamIds: readonly string[]): string[][] | string {
  const groups: string[][] = [];
  for (const group of raw ?? []) {
    if (!Array.isArray(group) || group.length < 2 || group.length > 12 || !group.every((id) => typeof id === "string")) {
      return "Each mutual-exclusivity group must list 2 to 12 stream ids";
    }
    const ids = group as string[];
    const unknown = ids.filter((id) => !streamIds.includes(id));
    if (unknown.length > 0) return `Mutual-exclusivity group names unknown streams: ${unknown.join(", ").slice(0, 200)}`;
    if (new Set(ids).size !== ids.length) return "A mutual-exclusivity group lists the same stream twice";
    groups.push(ids);
  }
  return groups;
}
