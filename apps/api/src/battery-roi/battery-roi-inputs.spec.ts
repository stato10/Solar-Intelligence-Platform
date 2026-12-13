import type { BatteryEntity } from "../domain/batteries/entities/battery.entity";
import { buildBatteryLimits, readExclusivityGroups } from "./battery-roi-inputs";
import { engineValidationMessage } from "./battery-roi.service";

function battery(overrides: Partial<BatteryEntity> = {}): BatteryEntity {
  return {
    id: "b1", siteId: "s1", label: null, manufacturer: null, model: null, serialNumber: null, chemistry: null,
    manufacturedAt: null, installedAt: null, nominalCapacityKwh: 10, usableCapacityKwh: null, nominalVoltageV: null,
    maxChargeKw: null, maxDischargeKw: null, roundTripEfficiencyPercent: null, stateOfHealthPercent: null,
    stateOfHealthMeasuredAt: null, cycleCount: null, firmwareVersion: null, carbonFootprintKgCo2ePerKwh: null,
    recycledContentPercent: null, warrantyYears: null, warrantyThroughputMwh: null, passportUrl: null,
    dataAccessLevel: "private", provenance: {}, createdAt: "", updatedAt: "", ...overrides
  };
}

describe("buildBatteryLimits", () => {
  it("fills gaps with defaults and marks them assumed or estimated", () => {
    const { limits, inputs } = buildBatteryLimits(battery(), {});
    expect(limits).toEqual({
      usableCapacityKwh: 10, maxPowerKw: 5, roundTripEfficiencyPercent: 90, stateOfHealthPercent: 100,
      annualDegradationPercent: 2, maxCyclesPerYear: 365, warrantyThroughputMwh: null, throughputToDateMwh: 0
    });
    expect(inputs.usableCapacityKwh.provenance).toEqual({ source: "engine_estimate", reliability: "estimated" });
    expect(inputs.maxPowerKw.provenance).toEqual({ source: "system_default", reliability: "assumed" });
    expect(inputs.stateOfHealthPercent.provenance.reliability).toBe("assumed");
    expect(inputs.annualDegradationPercent.provenance.reliability).toBe("assumed");
  });

  it("uses stored passport values with their provenance", () => {
    const passport = { source: "battery_passport" as const, reliability: "verified" as const };
    const { limits, inputs } = buildBatteryLimits(
      battery({
        usableCapacityKwh: 9.5, maxChargeKw: 6, maxDischargeKw: 4, roundTripEfficiencyPercent: 94,
        stateOfHealthPercent: 97, cycleCount: 200, warrantyThroughputMwh: 30,
        provenance: { stateOfHealthPercent: passport, maxDischargeKw: passport }
      }),
      { annualDegradationPercent: 3, maxCyclesPerYear: 250 }
    );
    expect(limits).toMatchObject({ usableCapacityKwh: 9.5, maxPowerKw: 4, roundTripEfficiencyPercent: 94, stateOfHealthPercent: 97, throughputToDateMwh: 1.9 });
    expect(inputs.stateOfHealthPercent.provenance).toEqual(passport);
    expect(inputs.maxPowerKw.provenance).toEqual(passport);
    expect(inputs.annualDegradationPercent.provenance.source).toBe("user_input");
    expect(inputs.throughputToDateMwh.provenance.source).toBe("engine_estimate");
  });
});

describe("engineValidationMessage", () => {
  it("passes on the engine's own messages and hides schema messages", () => {
    expect(engineValidationMessage({ detail: [{ msg: "Value error, Stream a: window only applies to power streams" }] }).client).toBe(
      "Stream a: window only applies to power streams"
    );
    const schema = engineValidationMessage({ detail: [{ msg: "Input should be greater than 0", loc: ["body", "battery"] }] });
    expect(schema.client).toBe("Check the revenue streams and battery inputs.");
    expect(schema.log).toBe("Input should be greater than 0");
    expect(engineValidationMessage(null).client).toBe("Check the revenue streams and battery inputs.");
  });
});

describe("readExclusivityGroups", () => {
  const ids = ["a", "b", "c"];
  it("accepts valid groups", () => {
    expect(readExclusivityGroups([["a", "b"]], ids)).toEqual([["a", "b"]]);
    expect(readExclusivityGroups(undefined, ids)).toEqual([]);
  });
  it.each([[["a"]], [["a", 1]], ["ab"], [["a", "z"]], [["a", "a"]]])("rejects %j", (group) => {
    expect(typeof readExclusivityGroups([group], ids)).toBe("string");
  });
});
