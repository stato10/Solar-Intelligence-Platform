import type { LocalDay } from "../telemetry/connectors/site-time";

export interface CoveredInterval {
  timestamp: Date;
  intervalMinutes: number;
}

/**
 * Share of a day's energy that may be missing from its readings. The drop rules
 * act from 5 % on (MIN_SHOWN_DROP), so missing data alone must stay below that.
 */
export const MAX_MISSING_ENERGY_SHARE = 0.05;
/**
 * Part of the daylight left out at each end: inverters wake late and sleep
 * early. A twelfth holds under 2 % of the day's energy, whatever its length.
 */
export const DAYLIGHT_EDGE_SHARE = 1 / 12;

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const RAD = Math.PI / 180;

/**
 * Sunrise and sunset of a local day. Standard declination and equation-of-time
 * formulas, good to a few minutes. Null when the sun is up for less than two hours.
 */
export function daylight(day: LocalDay, latitude: number, longitude: number): { sunrise: Date; sunset: Date } | null {
  const midnight = Date.parse(`${day.date}T00:00:00Z`);
  const dayOfYear = (midnight - Date.UTC(Number(day.date.slice(0, 4)), 0, 1)) / DAY_MS + 1;
  const declination = 23.45 * Math.sin((360 / 365) * (dayOfYear + 284) * RAD);
  const cosHourAngle = -Math.tan(latitude * RAD) * Math.tan(declination * RAD);
  const halfDayMinutes = (Math.acos(Math.min(1, Math.max(-1, cosHourAngle))) / RAD) * 4;
  if (halfDayMinutes < 60) return null;
  const b = (360 / 365) * (dayOfYear - 81) * RAD;
  const equationOfTime = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  let noon = midnight + (720 - 4 * longitude - equationOfTime) * MINUTE_MS;
  // Near the date line the zone can be a day away from what the longitude says.
  if (noon >= day.end.getTime()) noon -= DAY_MS;
  else if (noon < day.start.getTime()) noon += DAY_MS;
  return { sunrise: new Date(noon - halfDayMinutes * MINUTE_MS), sunset: new Date(noon + halfDayMinutes * MINUTE_MS) };
}

/**
 * Estimated share (0-1) of the day's energy made while no reading covers the
 * daylight (without its edges). Power follows a half sine from sunrise to
 * sunset, so an hour at noon weighs far more than one in the morning, and
 * several short holes add up. The panels' orientation is not considered
 * (TECH_DEBT X42).
 *
 * Summed minutes are not enough: vendors that report nights as zeros reach
 * them with half the daylight missing, which would look like a drop although
 * only the data is missing. A reported zero is data: an inverter that was off
 * is a real loss.
 */
export function missingEnergyShare(readings: CoveredInterval[], sun: { sunrise: Date; sunset: Date }): number {
  const sunrise = sun.sunrise.getTime();
  const dayLength = sun.sunset.getTime() - sunrise;
  const from = sunrise + dayLength * DAYLIGHT_EDGE_SHARE;
  const to = sunrise + dayLength * (1 - DAYLIGHT_EDGE_SHARE);
  const madeBy = (time: number) => (1 - Math.cos((Math.PI * (time - sunrise)) / dayLength)) / 2;
  const sorted = [...readings].sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  let coveredUntil = from;
  let missing = 0;
  for (const r of sorted) {
    const start = r.timestamp.getTime();
    if (start >= to) break;
    if (start > coveredUntil) missing += madeBy(start) - madeBy(coveredUntil);
    coveredUntil = Math.max(coveredUntil, start + r.intervalMinutes * MINUTE_MS);
  }
  return coveredUntil < to ? missing + madeBy(to) - madeBy(coveredUntil) : missing;
}

/** True when the readings hold (nearly) all of the day's production. */
export function coversDaylight(readings: CoveredInterval[], day: LocalDay, latitude: number, longitude: number): boolean {
  const sun = daylight(day, latitude, longitude);
  return sun !== null && missingEnergyShare(readings, sun) <= MAX_MISSING_ENERGY_SHARE;
}
