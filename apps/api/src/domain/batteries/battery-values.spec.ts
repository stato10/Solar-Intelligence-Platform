import { applyBatteryChanges, BatteryValidationError } from "./battery-values";

const now = new Date("2026-12-13T12:00:00Z");

describe("applyBatteryChanges", () => {
  it("creates a battery with default provenance for every field set", () => {
    const row = applyBatteryChanges(null, { nominalCapacityKwh: 10, chemistry: "lfp", label: "Garage" }, now);
    expect(row.nominalCapacityKwh).toBe(10);
    expect(row.dataAccessLevel).toBe("private");
    expect(row.provenance).toEqual({
      nominalCapacityKwh: { source: "user_input", reliability: "reported", observedAt: now.toISOString() },
      chemistry: { source: "user_input", reliability: "reported", observedAt: now.toISOString() }
    });
  });

  it("keeps passport provenance sent by the client", () => {
    const row = applyBatteryChanges(
      null,
      {
        nominalCapacityKwh: 5,
        stateOfHealthPercent: 98,
        provenance: { stateOfHealthPercent: { source: "battery_passport", reliability: "verified" } }
      },
      now
    );
    expect(row.provenance.stateOfHealthPercent).toEqual({ source: "battery_passport", reliability: "verified" });
  });

  it("updates only the fields sent and clears provenance of cleared fields", () => {
    const created = applyBatteryChanges(null, { nominalCapacityKwh: 10, cycleCount: 100 }, now);
    const existing = { ...created, manufacturedAt: null, installedAt: null, stateOfHealthMeasuredAt: null };
    const later = new Date("2026-12-14T00:00:00Z");
    const updated = applyBatteryChanges(existing, { cycleCount: null, stateOfHealthPercent: 95 }, later);
    expect(updated.nominalCapacityKwh).toBe(10);
    expect(updated.cycleCount).toBeNull();
    expect(updated.provenance.cycleCount).toBeUndefined();
    expect(updated.provenance.nominalCapacityKwh?.observedAt).toBe(now.toISOString());
    expect(updated.provenance.stateOfHealthPercent?.observedAt).toBe(later.toISOString());
  });

  it("writes only value columns and keeps provenance when a stored value is re-sent", () => {
    const created = applyBatteryChanges(
      null,
      {
        nominalCapacityKwh: 10,
        stateOfHealthPercent: 97,
        installedAt: "2026-01-01",
        provenance: { stateOfHealthPercent: { source: "battery_passport", reliability: "verified" } }
      },
      now
    );
    const existing = {
      ...created,
      manufacturedAt: null,
      installedAt: "2026-01-01T00:00:00.000Z",
      stateOfHealthMeasuredAt: null,
      id: "b1",
      siteId: "s1",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z"
    };
    const updated = applyBatteryChanges(existing, { stateOfHealthPercent: 97, installedAt: "2026-01-01", label: "x" }, now);
    expect(updated.provenance.stateOfHealthPercent).toEqual({ source: "battery_passport", reliability: "verified" });
    expect(updated.provenance.installedAt?.observedAt).toBe(now.toISOString());
    for (const key of ["id", "siteId", "createdAt", "updatedAt"]) expect(updated).not.toHaveProperty(key);
  });

  it.each([
    [{ stateOfHealthPercent: 90 }, /nominalCapacityKwh is required/],
    [{ nominalCapacityKwh: 10, usableCapacityKwh: 11 }, /cannot exceed/],
    [{ nominalCapacityKwh: 10, manufacturedAt: "2027-01-01" }, /future/],
    [{ nominalCapacityKwh: 10, manufacturedAt: "2026-06-01", installedAt: "2026-01-01" }, /before manufacturedAt/],
    [{ nominalCapacityKwh: 10, provenance: { cycleCount: { source: "user_input", reliability: "reported" } } }, /has no value/],
    [{ nominalCapacityKwh: 10, provenance: { label: { source: "user_input", reliability: "reported" } } }, /unknown field/]
  ])("rejects %j", (patch, message) => {
    expect(() => applyBatteryChanges(null, patch, now)).toThrow(BatteryValidationError);
    expect(() => applyBatteryChanges(null, patch, now)).toThrow(message);
  });

  it("rejects clearing dataAccessLevel", () => {
    const created = applyBatteryChanges(null, { nominalCapacityKwh: 10 }, now);
    const existing = { ...created, manufacturedAt: null, installedAt: null, stateOfHealthMeasuredAt: null };
    // @ts-expect-error null is not a valid access level, but JSON can send it.
    expect(() => applyBatteryChanges(existing, { dataAccessLevel: null }, now)).toThrow(/cannot be null/);
  });
});
