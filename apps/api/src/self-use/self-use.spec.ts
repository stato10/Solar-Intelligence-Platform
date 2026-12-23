import { measuredSelfUsePercent } from "./measured-self-use";
import { estimateSelfUsePercent, yearlyYieldPerKw, type SelfUseSite } from "./self-use-estimate";

const home: SelfUseSite = {
  latitude: 32.08, countryCode: "IL", timezone: "Asia/Jerusalem", systemSizeKw: 10, hasEv: false, batteries: []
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
    expect(estimate({ batteries: [{ nominalCapacityKwh: 11, usableCapacityKwh: 10 }] })).toBe(37);
  });

  it("never stores more than is left over or still bought", () => {
    const huge = [{ nominalCapacityKwh: 500, usableCapacityKwh: null }];
    expect(estimate({ systemSizeKw: 2, batteries: huge })).toBe(100);
    // 9,000 kWh consumed of about 15,970 produced.
    expect(estimate({ batteries: huge })).toBe(56);
  });

  it("does not treat a commercial roof as one home", () => {
    expect(estimate({ systemSizeKw: 100 })).toBeNull();
    expect(estimate({ systemSizeKw: 0 })).toBeNull();
  });
});

describe("measuredSelfUsePercent", () => {
  const days = (count: number, producedWh: number, exportedWh: number) =>
    Array.from({ length: count }, () => ({ producedWh, exportedWh }));

  it("is the energy that was not sold, weighted by production", () => {
    // 1 - (20 x 32 + 10 x 2) / (20 x 40 + 10 x 10) = 1 - 660 / 900
    expect(measuredSelfUsePercent([...days(20, 40, 32), ...days(10, 10, 2)])).toBe(27);
  });

  it("waits for 30 days", () => {
    expect(measuredSelfUsePercent(days(29, 40, 30))).toBeNull();
    expect(measuredSelfUsePercent(days(30, 40, 30))).toBe(25);
  });

  it("never reads an unknown export as all used at home", () => {
    expect(measuredSelfUsePercent(days(300, 40, 0))).toBeNull();
    // The meter came later: only the days since count.
    expect(measuredSelfUsePercent([...days(300, 40, 0), ...days(30, 40, 30)])).toBe(25);
  });

  it("stays within 0-100 when a battery sells yesterday's energy", () => {
    expect(measuredSelfUsePercent(days(30, 40, 41))).toBe(0);
  });
});
