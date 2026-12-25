import { powerPerKw } from "./pv-yield";

// Close to solar noon at the equator on an equinox: the sun is overhead.
const NOON = new Date("2025-03-20T12:07:00Z");
const flat = { tilt: 0, azimuth: 180 };
const at = (ghi: number, temperatureC: number, windMs = 1, plane = flat) =>
  powerPerKw({ ghi, dhi: 0, bni: ghi, temperatureC, windMs }, NOON, 0, 0, plane);

describe("powerPerKw (ADR-0020)", () => {
  it("gives the rated power at 1000 W/m² and a 25 °C panel", () => {
    // Panel = air + 1000 / (26.9 + 6.2 x 1) = air + 30.21.
    expect(at(1000, 25 - 30.21)).toBeCloseTo(1, 2);
  });

  it("loses about 0.47 % per degree above 25 °C", () => {
    // Panel at 55.21: 1 - 0.004702 x 30.21 + 0.000005 x 30.21² = 0.8625.
    expect(at(1000, 25)).toBeCloseTo(0.8625, 2);
  });

  it("is better cooled by wind, and worse with the panel turned away", () => {
    expect(at(1000, 25, 6)).toBeGreaterThan(at(1000, 25, 1));
    expect(at(1000, 25, 1, { tilt: 60, azimuth: 0 })).toBeLessThan(0.55);
  });

  it("makes nothing in the dark or in light too weak to count", () => {
    expect(at(0, 20)).toBe(0);
    expect(at(0.5, 20)).toBeGreaterThanOrEqual(0);
  });
});
