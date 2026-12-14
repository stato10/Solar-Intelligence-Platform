import { formatSiteTime, siteTimeCandidates } from "../telemetry/connectors/site-time";
import type { DaylightWeatherSummary } from "../data-ingestion/period-weather";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The measured day the loss split is evaluated for (ADR-0011). */
export interface LossPeriod {
  /** YYYY-MM-DD, site-local. */
  date: string;
  actualKwh: number;
  /** Daylight weather of the same day; null when it could not be observed. */
  weather: DaylightWeatherSummary | null;
}

export interface LocalDay {
  date: string;
  /** First instant of the day, UTC. */
  start: Date;
  /** First instant of the next day, UTC. */
  end: Date;
}

/** First instant of a local date (the earliest wall time that exists that day). */
function startOfLocalDay(date: string, timeZone: string): Date {
  // Midnight can be skipped by a DST change; then the day starts at 01:00.
  for (const time of ["00:00:00", "01:00:00"]) {
    const candidates = siteTimeCandidates(`${date} ${time}`, timeZone);
    if (candidates.length > 0) return candidates[0];
  }
  throw new Error(`Cannot resolve the start of ${date} in ${timeZone}.`);
}

const shiftDate = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** The last full local calendar day before `now` at the site. */
export function lastCompleteLocalDay(now: Date, timeZone: string): LocalDay {
  const today = formatSiteTime(now, timeZone).slice(0, 10);
  const date = shiftDate(today, -1);
  return { date, start: startOfLocalDay(date, timeZone), end: startOfLocalDay(today, timeZone) };
}

/**
 * Measured production for the day, or null when it cannot be trusted as a
 * full day: the last sync must be after the day ended and there must be
 * readings in it. A day with readings but zero energy is kept (it is data).
 */
export function measuredDayKwh(input: {
  day: LocalDay;
  lastSyncAt: Date | null;
  readingCount: number;
  totalWh: number | null;
}): number | null {
  if (!input.lastSyncAt || input.lastSyncAt < input.day.end) return null;
  if (input.readingCount === 0 || input.totalWh === null || !Number.isFinite(input.totalWh) || input.totalWh < 0) {
    return null;
  }
  return Math.round(input.totalWh) / 1000;
}
