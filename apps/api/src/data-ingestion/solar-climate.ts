import type { AirSample } from "../integrations/providers/adapters/open-meteo-air-history.provider";
import type { CamsHour } from "../integrations/providers/adapters/cams-irradiance";
import { powerPerKw, type HourWeather, type PanelPlane } from "../integrations/providers/common/pv-yield";

/**
 * Pure parts of the CAMS typical day (ADR-0020): years of hours become one
 * average per month and UTC hour, from which any panel direction can be
 * calculated later without asking CAMS again. On three years in Petah Tikva
 * this is within 1 % of calculating every hour, for all directions tried.
 */

/** Full years in one request; three took CAMS about 75 seconds. */
export const CLIMATE_YEARS = 3;
/** About 5 km, the resolution of the satellite data. */
const CELLS_PER_DEGREE = 20;
const HOUR_MS = 3_600_000;
const SLOTS = 12 * 24;
/** A slot with less of its hours than this would shift the average. */
const MIN_COVERAGE = 0.9;
const DAYS_PER_MONTH = [31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** ghi, dhi, bni (W/m²), temperature (°C), wind (m/s) of one month and UTC hour. */
export type ClimateSlot = [number, number, number, number, number];

export interface MapCell {
  key: string;
  latitude: number;
  longitude: number;
}

export function mapCell(latitude: number, longitude: number): MapCell {
  const snap = (value: number) => Math.round(value * CELLS_PER_DEGREE) / CELLS_PER_DEGREE + 0;
  const lat = snap(latitude);
  const lon = snap(longitude);
  return { key: `${lat.toFixed(2)}:${lon.toFixed(2)}`, latitude: lat, longitude: lon };
}

/** The last full calendar years. A week is left for CAMS to finish December. */
export function climateYears(now: Date): { firstYear: number; lastYear: number } {
  const lastYear = new Date(now.getTime() - 7 * 24 * HOUR_MS).getUTCFullYear() - 1;
  return { firstYear: lastYear - CLIMATE_YEARS + 1, lastYear };
}

/** Averages per month (0-11) and UTC hour, in that order. Throws when a slot has too few hours. */
export function buildClimate(
  hours: CamsHour[],
  air: Map<number, AirSample>,
  years: { firstYear: number; lastYear: number }
): ClimateSlot[] {
  const sums = Array.from({ length: SLOTS }, () => ({ n: 0, total: [0, 0, 0, 0, 0] }));
  for (const { start, end, ghi, dhi, bni } of hours) {
    const year = start.getUTCFullYear();
    if (year < years.firstYear || year > years.lastYear) continue;
    const before = air.get(start.getTime());
    // The last hour of the range has no sample at its end.
    const after = air.get(end.getTime()) ?? before;
    if (ghi === null || dhi === null || bni === null || !before || !after) continue;
    const slot = sums[start.getUTCMonth() * 24 + start.getUTCHours()];
    slot.n += 1;
    [ghi, dhi, bni, (before.temperatureC + after.temperatureC) / 2, (before.windMs + after.windMs) / 2].forEach(
      (value, i) => (slot.total[i] += value)
    );
  }
  const yearCount = years.lastYear - years.firstYear + 1;
  return sums.map(({ n, total }, i) => {
    if (n < Math.floor(DAYS_PER_MONTH[Math.floor(i / 24)]) * yearCount * MIN_COVERAGE) {
      throw new Error("CAMS or air temperature history has too many gaps for a typical year.");
    }
    return total.map((value) => Math.round((value / n) * 100) / 100) as ClimateSlot;
  });
}

/** Stored JSON back to slots; null when it is not what `buildClimate` wrote. */
export function readClimate(value: unknown): ClimateSlot[] | null {
  if (!Array.isArray(value) || value.length !== SLOTS) return null;
  const valid = value.every((slot) => Array.isArray(slot) && slot.length === 5 && slot.every((v) => Number.isFinite(v)));
  return valid ? (value as ClimateSlot[]) : null;
}

/** Average day of the year per installed kW, before the owner's system losses. */
export function typicalDayKwhPerKw(slots: ClimateSlot[], at: { latitude: number; longitude: number }, plane: PanelPlane): number {
  let yearKwh = 0;
  slots.forEach(([ghi, dhi, bni, temperatureC, windMs], i) => {
    const month = Math.floor(i / 24);
    const weather: HourWeather = { ghi, dhi, bni, temperatureC, windMs };
    // The sun of the month's middle day, in the middle of the hour. The year does not matter.
    const instant = new Date(Date.UTC(2025, month, 16, i % 24, 30));
    yearKwh += powerPerKw(weather, instant, at.latitude, at.longitude, plane) * DAYS_PER_MONTH[month];
  });
  return yearKwh / 365.25;
}
