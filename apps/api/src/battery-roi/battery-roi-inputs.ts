import { ASSUMED_DEFAULT, provenanceOf, type FieldProvenance } from "../common/provenance";
import type { BatteryEntity } from "../domain/batteries/entities/battery.entity";
import type { RuleCategory } from "../regulation/dto/regulatory-rules-query.dto";
import type { BatteryRoiRequestDto, StreamKind } from "./battery-roi.dto";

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
  // A stored SoH of 0 is rejected by the service before this point.
  const soh = battery.stateOfHealthPercent;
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

/**
 * Which rule categories a stream of each kind may cite. Premiums and feed-in
 * tariffs exist only by regulation, so they must cite a rule of their own
 * category: otherwise a pending premium could be made binding by leaving the
 * code out or citing an unrelated enacted rule.
 */
export const RULE_REQUIRED_KINDS: readonly StreamKind[] = ["premium", "feed_in_tariff"];
export const ALLOWED_RULE_CATEGORIES: Record<StreamKind, readonly RuleCategory[]> = {
  premium: ["premium"],
  feed_in_tariff: ["feed_in_tariff"],
  export_avoidance: ["export_limit"],
  energy_arbitrage: ["revenue_stacking"],
  ancillary_service: ["revenue_stacking"],
  capacity_payment: ["revenue_stacking"],
  utility_contract: ["revenue_stacking"],
  self_consumption: [],
  backup_value: []
};

/** Error message for a stream whose rule citation does not fit its kind, or null. */
export function streamRuleError(
  stream: { id: string; kind: StreamKind; regulatoryRuleCode?: string },
  ruleCategory: RuleCategory | undefined
): string | null {
  if (!stream.regulatoryRuleCode) {
    return RULE_REQUIRED_KINDS.includes(stream.kind)
      ? `Stream ${stream.id}: a ${stream.kind} stream must cite its regulatoryRuleCode`
      : null;
  }
  const allowed = ALLOWED_RULE_CATEGORIES[stream.kind];
  if (ruleCategory === undefined || !allowed.includes(ruleCategory)) {
    return allowed.length === 0
      ? `Stream ${stream.id}: a ${stream.kind} stream cannot cite a regulatory rule`
      : `Stream ${stream.id}: a ${stream.kind} stream must cite a rule of category ${allowed.join(" or ")}`;
  }
  return null;
}
