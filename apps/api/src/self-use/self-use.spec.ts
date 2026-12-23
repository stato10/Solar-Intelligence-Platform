import { measuredSelfUse } from "./measured-self-use";
import { estimateSelfUsePercent, yearlyYieldPerKw, type SelfUseSite } from "./self-use-estimate";

const home: SelfUseSite = {
  latitude: 32.08, countryCode: "IL", timezone: "Asia/Jerusalem", systemSizeKw: 10, hasEv: false, hasBattery: false, batteries: []
};
const estimate = (changes: Partial<SelfUseSite>) => estimateSelfUsePercent({ ...home, ...changes });

describe("estimateSelfUsePercent (X50)", () => {
  it("matches the metered homes the curve comes from", () => {
    // Sizes that give the studies' production / consumption: UK 0.533, Victoria 1.407.
    const sizeFor = (r: number, latitude: number, consumed: number) => (r * consumed) / yearlyYieldPerKw(latitude);
    expect(estimate({ latitude: 52, countryCode: "GB", systemSizeKw: sizeFor(0.533, 52, 2700) })).toBe(45);
    expect(estimate({ latitude: -37.8, countryCode: "AU", systemSizeKw: sizeFor(1.407, -37.8, 3900) })).toBe(27);
    // JRC, 144 German homes: 20-40 % when production equals consumption.
    expect(estimate({ latitude: 51, countryCode: "DE", systemSizeKw: sizeFor(1, 51, 3900) })).toBe(33);
  });

  it("estimates an Israeli 10 kW home, also before its country is known", () => {
    expect(estimate({})).toBe(23);
    expect(estimate({ countryCode: null })).toBe(23);
  });

  it("goes up with a smaller system, an electric car or a battery", () => {
    expect(estimate({ systemSizeKw: 4 })).toBe(39);
    expect(estimate({ hasEv: true })).toBe(27);
    // 10 kWh usable x 0.6 x 365 = 2,190 of about 16,000 kWh.
    expect(estimate({ batteries: [{ nominalCapacityKwh: 11, usableCapacityKwh: 10, stateOfHealthPercent: null }] })).toBe(37);
  });

  it("counts a battery that was only ticked, and not one that is worn out", () => {
    expect(estimate({ hasBattery: true })).toBe(37);
    const worn = (stateOfHealthPercent: number) => [{ nominalCapacityKwh: 11, usableCapacityKwh: 10, stateOfHealthPercent }];
    expect(estimate({ hasBattery: true, batteries: worn(0) })).toBe(23);
    expect(estimate({ batteries: worn(50) })).toBe(30);
  });

  it("knows the country from the time zone until it is resolved", () => {
    const us = { latitude: 35, systemSizeKw: 8 };
    expect(estimate({ ...us, countryCode: null, timezone: "America/Chicago" })).toBe(estimate({ ...us, countryCode: "US" }));
    expect(estimate({ ...us, countryCode: "US" })).toBeGreaterThan(estimate({ ...us, countryCode: "FR" }) ?? 0);
  });

  it("never stores more than is left over or still bought", () => {
    const huge = [{ nominalCapacityKwh: 500, usableCapacityKwh: null, stateOfHealthPercent: null }];
    expect(estimate({ systemSizeKw: 2, batteries: huge })).toBe(100);
    // 9,000 kWh consumed of about 15,970 produced.
    expect(estimate({ batteries: huge })).toBe(56);
  });

  it("does not treat a commercial roof as one home", () => {
    expect(estimate({ systemSizeKw: 100 })).toBeNull();
    expect(estimate({ systemSizeKw: 0 })).toBeNull();
  });
});

describe("measuredSelfUse", () => {
  const percent = (days: Parameters<typeof measuredSelfUse>[0]) => measuredSelfUse(days)?.percent ?? null;
  const days = (count: number, producedWh: number, exportedWh: number) =>
    Array.from({ length: count }, () => ({ producedWh, exportedWh }));

  it("is the energy that was not sold, weighted by production", () => {
    // 1 - (20 x 32 + 10 x 2) / (20 x 40 + 10 x 10) = 1 - 660 / 900
    expect(percent([...days(20, 40, 32), ...days(10, 10, 2)])).toBe(27);
  });

  it("waits for 30 days", () => {
    expect(percent(days(29, 40, 30))).toBeNull();
    expect(percent(days(30, 40, 30))).toBe(25);
  });

  it("never reads an unknown export as all used at home", () => {
    expect(percent(days(300, 40, 0))).toBeNull();
    // The meter came later: only the days since count.
    expect(percent([...days(300, 40, 0), ...days(30, 40, 30)])).toBe(25);
  });

  it("does not count a meter that stopped as all used at home", () => {
    expect(percent([...days(60, 40, 30), ...days(300, 40, 0)])).toBe(25);
    expect(percent([...days(1, 40, 30), ...days(29, 40, 0)])).toBeNull();
    // A battery that takes everything for some days is real: 1 - 30 x 10 / (30 x 30 + 30 x 20).
    expect(percent(Array.from({ length: 30 }, () => [...days(1, 30, 10), ...days(1, 20, 0)]).flat())).toBe(80);
  });

  it("stays within 0-100 when a battery sells yesterday's energy", () => {
    expect(percent(days(30, 40, 41))).toBe(0);
  });
});
