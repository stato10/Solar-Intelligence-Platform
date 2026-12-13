import {
  mergeProvenance,
  parseClientProvenance,
  ProvenanceError,
  provenanceOf,
  readStoredProvenance
} from "./provenance";

const now = new Date("2026-12-13T12:00:00Z");
const fields = ["stateOfHealthPercent", "cycleCount"];

describe("parseClientProvenance", () => {
  it("accepts a valid map and normalizes observedAt", () => {
    expect(
      parseClientProvenance(
        { stateOfHealthPercent: { source: "battery_passport", reliability: "verified", observedAt: "2026-12-01" } },
        fields,
        now
      )
    ).toEqual({
      stateOfHealthPercent: { source: "battery_passport", reliability: "verified", observedAt: "2026-12-01T00:00:00.000Z" }
    });
  });

  it.each([
    [{ unknownField: { source: "user_input", reliability: "reported" } }, /unknown field/],
    [{ cycleCount: { source: "bms_telemetry", reliability: "reported" } }, /source must be one of/],
    [{ cycleCount: { source: "user_input", reliability: "measured" } }, /reliability must be one of/],
    [{ cycleCount: { source: "user_input", reliability: "reported", observedAt: "2027-01-01" } }, /future/],
    [{ cycleCount: { source: "user_input", reliability: "reported", observedAt: "nope" } }, /ISO-8601/],
    [{ cycleCount: { source: "user_input", reliability: "reported", note: "x".repeat(201) } }, /at most 200/],
    [{ cycleCount: { source: "user_input", reliability: "reported", extra: 1 } }, /unknown keys/],
    [{ cycleCount: "user_input" }, /must be an object/],
    [["cycleCount"], /keyed by field name/]
  ])("rejects %j", (input, message) => {
    expect(() => parseClientProvenance(input, fields, now)).toThrow(ProvenanceError);
    expect(() => parseClientProvenance(input, fields, now)).toThrow(message);
  });

  it("treats a missing map as empty", () => {
    expect(parseClientProvenance(undefined, fields, now)).toEqual({});
  });
});

describe("mergeProvenance", () => {
  const existing = { cycleCount: { source: "installer_report" as const, reliability: "reported" as const } };

  it("records user_input/reported for changed fields without explicit provenance", () => {
    expect(
      mergeProvenance({ existing, explicit: {}, changedFields: ["stateOfHealthPercent"], clearedFields: [], now })
    ).toEqual({
      ...existing,
      stateOfHealthPercent: { source: "user_input", reliability: "reported", observedAt: now.toISOString() }
    });
  });

  it("lets explicit provenance win and drops cleared fields", () => {
    const explicit = { stateOfHealthPercent: { source: "battery_passport" as const, reliability: "verified" as const } };
    expect(
      mergeProvenance({ existing, explicit, changedFields: ["stateOfHealthPercent"], clearedFields: ["cycleCount"], now })
    ).toEqual(explicit);
  });
});

describe("readStoredProvenance", () => {
  it("drops entries that no longer match the enums", () => {
    expect(
      readStoredProvenance({
        a: { source: "user_input", reliability: "reported" },
        b: { source: "renamed", reliability: "reported" },
        c: "garbage"
      })
    ).toEqual({ a: { source: "user_input", reliability: "reported" } });
    expect(readStoredProvenance(null)).toEqual({});
  });
});

describe("provenanceOf", () => {
  it("marks missing values as assumed defaults", () => {
    expect(provenanceOf({}, "x", false)).toEqual({ source: "system_default", reliability: "assumed" });
    expect(provenanceOf({}, "x", true)).toEqual({ source: "user_input", reliability: "reported" });
  });
});
