export interface CoveredInterval {
  timestamp: Date;
  intervalMinutes: number;
}

/** Longest hole in a day's daylight readings that still counts as a full day. */
export const MAX_PRODUCTION_GAP_MINUTES = 60;
/** Start and end of daylight left out: inverters wake late and sleep early, and little energy is made. */
export const DAYLIGHT_EDGE_MINUTES = 60;

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const RAD = Math.PI / 180;

/**
 * UTC start and end of a local date's daylight, without its first and last
 * hour. Standard declination and equation-of-time formulas, good to a few
 * minutes. Null when the sun is up for less than two hours.
 */
export function daylightWindow(date: string, latitude: number, longitude: number): { start: Date; end: Date } | null {
  const midnight = Date.parse(`${date}T00:00:00Z`);
  const dayOfYear = (midnight - Date.UTC(Number(date.slice(0, 4)), 0, 1)) / DAY_MS + 1;
  const declination = 23.45 * Math.sin((360 / 365) * (dayOfYear + 284) * RAD);
  const cosHourAngle = -Math.tan(latitude * RAD) * Math.tan(declination * RAD);
  const halfDayMinutes = (Math.acos(Math.min(1, Math.max(-1, cosHourAngle))) / RAD) * 4;
  const b = (360 / 365) * (dayOfYear - 81) * RAD;
  const equationOfTime = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  const noon = midnight + (720 - 4 * longitude - equationOfTime) * MINUTE_MS;
  const half = halfDayMinutes - DAYLIGHT_EDGE_MINUTES;
  return half <= 0 ? null : { start: new Date(noon - half * MINUTE_MS), end: new Date(noon + half * MINUTE_MS) };
}

/**
 * Longest stretch of the window no reading covers, in minutes. Vendors that
 * report nights as zeros pass a whole-day coverage check with half the
 * daylight missing, which would look like a drop although only the data is
 * missing. A reported zero is data: an inverter that was off is a real loss.
 */
export function longestGapMinutes(readings: CoveredInterval[], window: { start: Date; end: Date }): number {
  const from = window.start.getTime();
  const to = window.end.getTime();
  const sorted = [...readings].sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  let coveredUntil = from;
  let gap = 0;
  for (const r of sorted) {
    const start = r.timestamp.getTime();
    if (start >= to) break;
    gap = Math.max(gap, start - coveredUntil);
    coveredUntil = Math.max(coveredUntil, start + r.intervalMinutes * MINUTE_MS);
  }
  return Math.max(gap, to - coveredUntil) / MINUTE_MS;
}
