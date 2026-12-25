import type { CamsHour } from "../integrations/providers/adapters/cams-irradiance";
import { buildClimate, climateYears, mapCell, readClimate, typicalDayKwhPerKw } from "./solar-climate";

const HOUR = 3_600_000;
const YEARS = { firstYear: 2023, lastYear: 2025 };
const PLACE = { latitude: 32.1, longitude: 34.9 };

/** Three years of the same clear day: a sine of sun from 04:00 to 16:00 UTC, 24 °C, 2 m/s. */
function history(change: (hour: CamsHour) => CamsHour | null = (h) => h) {
  const hours: CamsHour[] = [];
  const air = new Map<number, { temperatureC: number; windMs: number }>();
  for (let t = Date.UTC(2023, 0, 1); t < Date.UTC(2026, 0, 1); t += HOUR) {
    const start = new Date(t);
    const sun = Math.max(0, Math.sin(((start.getUTCHours() + 0.5 - 4) / 12) * Math.PI));
    const hour = change({ start, end: new Date(t + HOUR), toa: 1000 * sun, ghi: 700 * sun, dhi: 150 * sun, bni: 650 * sun });
    if (hour) hours.push(hour);
    air.set(t, { temperatureC: 24, windMs: 2 });
  }
  return { hours, air };
}

describe("solar climate (ADR-0020)", () => {
  it("shares one 5 km cell between neighbours and hides the exact address", () => {
    expect(mapCell(32.0889, 34.8864)).toEqual({ key: "32.10:34.90", latitude: 32.1, longitude: 34.9 });
    expect(mapCell(32.0801, 34.8951).key).toBe("32.10:34.90");
    expect(mapCell(-0.01, 0.01).key).toBe("0.00:0.00");
  });

  it("asks for full years that CAMS has finished", () => {
    expect(climateYears(new Date("2026-12-25T10:00:00Z"))).toEqual(YEARS);
    expect(climateYears(new Date("2027-01-03T10:00:00Z"))).toEqual(YEARS);
    expect(climateYears(new Date("2027-01-09T10:00:00Z"))).toEqual({ firstYear: 2024, lastYear: 2026 });
  });

  it("averages every month and hour, and survives storage", () => {
    const { hours, air } = history();
    const slots = buildClimate(hours, air, YEARS);
    expect(slots).toHaveLength(288);
    // June, 09:00-10:00 UTC: sin(5.5/12 of pi) = 0.9914.
    expect(slots[5 * 24 + 9]).toEqual([694.01, 148.72, 644.44, 24, 2]);
    expect(readClimate(JSON.parse(JSON.stringify(slots)))).toEqual(slots);
    expect(readClimate(slots.slice(1))).toBeNull();
    expect(readClimate(undefined)).toBeNull();
  });

  it("refuses a history with a month missing, instead of a wrong average", () => {
    const noJuly = history((h) => (h.start.getUTCMonth() === 6 ? { ...h, ghi: null } : h));
    expect(() => buildClimate(noJuly.hours, noJuly.air, YEARS)).toThrow(/gaps/);
    const { hours } = history();
    expect(() => buildClimate(hours, new Map(), YEARS)).toThrow(/gaps/);
  });

  it("follows the direction of the panels", () => {
    const { hours, air } = history();
    const slots = buildClimate(hours, air, YEARS);
    const day = (tilt: number, azimuth: number) => typicalDayKwhPerKw(slots, PLACE, { tilt, azimuth });
    expect(day(25, 180)).toBeGreaterThan(day(0, 180));
    expect(day(25, 0)).toBeLessThan(day(0, 180));
  });

  it("makes 80-95 % of the light that falls on the panels", () => {
    // All diffuse, so a flat panel gets exactly the 5.36 kWh/m² of the horizontal.
    const { hours, air } = history((h) => ({ ...h, dhi: h.ghi, bni: 0 }));
    const day = typicalDayKwhPerKw(buildClimate(hours, air, YEARS), PLACE, { tilt: 0, azimuth: 180 });
    expect(day).toBeGreaterThan(5.36 * 0.8);
    expect(day).toBeLessThan(5.36 * 0.95);
  });
});
