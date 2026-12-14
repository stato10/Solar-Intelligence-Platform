import { bindingFor, checkApplicability, checkJurisdiction, inForce, readThreshold, type RuleForBinding } from "./rule-binding";

const asOf = new Date("2026-12-13T00:00:00Z");
const enacted: RuleForBinding = {
  jurisdiction: "IL",
  status: "enacted",
  effectiveDate: new Date("2026-12-01T00:00:00Z"),
  expiresAt: null,
  applicabilityThreshold: null
};
const home = { country: "IL", assetType: "pv_plus_storage" as const, segment: "residential" as const, capacityKw: 10, storageKwh: 10 };

describe("inForce", () => {
  it.each([
    [{ status: "pending_decision" }, "not_enacted"],
    [{ status: "consultation" }, "not_enacted"],
    [{ effectiveDate: null }, "no_effective_date"],
    [{ effectiveDate: new Date("2027-02-18T00:00:00Z") }, "not_yet_effective"],
    [{ expiresAt: new Date("2026-12-13T00:00:00Z") }, "expired"],
    [{}, "in_force"]
  ] as const)("%j -> %s", (override, reason) => {
    const result = inForce({ ...enacted, ...override }, asOf);
    expect(result.reason).toBe(reason);
    expect(result.binding).toBe(reason === "in_force");
  });
});

describe("checkApplicability", () => {
  it("applies when there is no threshold", () => {
    expect(checkApplicability(null, home)).toBe("applies");
  });

  it("filters by asset type, segment and size", () => {
    expect(checkApplicability({ assetTypes: ["pv", "wind"] }, home)).toBe("not_applicable");
    expect(checkApplicability({ segments: ["ci", "utility"] }, home)).toBe("not_applicable");
    expect(checkApplicability({ minCapacityKw: 10000 }, home)).toBe("not_applicable");
    expect(checkApplicability({ minCapacityKw: 10, maxCapacityKw: 10 }, home)).toBe("applies");
    expect(checkApplicability({ storageKwhAbove: 2 }, home)).toBe("applies");
    expect(checkApplicability({ storageKwhAbove: 2 }, { ...home, storageKwh: 2 })).toBe("not_applicable");
  });

  it("is unknown when the asset lacks a value the threshold needs", () => {
    expect(checkApplicability({ minVoltageKv: 161 }, home)).toBe("unknown");
    expect(checkApplicability({ segments: ["ci"] }, { assetType: "storage" })).toBe("unknown");
    // A definite mismatch wins over an unknown.
    expect(checkApplicability({ minVoltageKv: 161, minCapacityKw: 10000 }, home)).toBe("not_applicable");
  });
});

describe("bindingFor", () => {
  it("never binds a pending decision such as the Israeli urban premium", () => {
    expect(
      bindingFor({ ...enacted, status: "pending_decision", effectiveDate: null, applicabilityThreshold: { assetTypes: ["pv", "pv_plus_storage"] } }, home, asOf)
    ).toEqual({ binding: false, reason: "not_enacted" });
  });

  it("binds an enacted rule in force that applies", () => {
    expect(bindingFor({ ...enacted, applicabilityThreshold: { assetTypes: ["storage", "pv_plus_storage"] } }, home, asOf)).toEqual({
      binding: true,
      reason: "in_force"
    });
  });

  it("does not bind when applicability is unknown or negative", () => {
    expect(bindingFor({ ...enacted, applicabilityThreshold: { minVoltageKv: 161 } }, home, asOf).reason).toBe("applicability_unknown");
    expect(bindingFor({ ...enacted, applicabilityThreshold: { minCapacityKw: 10000 } }, home, asOf).reason).toBe("not_applicable");
  });
});

describe("checkJurisdiction", () => {
  it.each([
    ["IL", "IL", "applies"],
    ["IL", "il", "applies"],
    ["PH", "IL", "not_applicable"],
    ["EU", "DE", "applies"],
    ["EU", "IL", "not_applicable"],
    ["US-CA", "US", "unknown"],
    ["US-CA", "IL", "not_applicable"],
    ["IL", undefined, "unknown"]
  ] as const)("%s for %s -> %s", (jurisdiction, country, expected) => {
    expect(checkJurisdiction(jurisdiction, country)).toBe(expected);
  });
});

describe("bindingFor jurisdiction", () => {
  it("does not bind a rule of another country or an unknown country", () => {
    expect(bindingFor({ ...enacted, jurisdiction: "PH" }, home, asOf).reason).toBe("other_jurisdiction");
    expect(bindingFor(enacted, { ...home, country: undefined }, asOf).reason).toBe("jurisdiction_unknown");
    expect(bindingFor({ ...enacted, jurisdiction: "EU" }, { ...home, country: "FR" }, asOf).binding).toBe(true);
  });
});

describe("readThreshold", () => {
  it("keeps known keys and drops invalid values", () => {
    expect(readThreshold({ minCapacityKw: 10000, assetTypes: ["pv", "nuclear"], bogus: 1, minVoltageKv: "161" })).toEqual({
      minCapacityKw: 10000,
      assetTypes: ["pv"]
    });
    expect(readThreshold(null)).toBeNull();
  });
});
