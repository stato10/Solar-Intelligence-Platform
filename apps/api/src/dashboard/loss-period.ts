import { localDayOf, type LocalDay } from "../telemetry/connectors/site-time";
import type { DaylightWeatherSummary } from "../data-ingestion/period-weather";

export type { LocalDay };

/** The measured day the loss split is evaluated for (ADR-0011). */
export interface LossPeriod {
  /** YYYY-MM-DD, site-local. */
  date: string;
  actualKwh: number;
  /** Daylight weather of the same day. */
  weather: DaylightWeatherSummary;
  /** Expected production under that day's measured irradiance (weatherAdjustedDayKwh). */
  weatherAdjustedKwh: number;
}

/** Share of the day's daylight hours the readings must cover. */
export const MIN_DAYLIGHT_COVERAGE = 0.8;

/** The last full local calendar day before `now` at the site. */
export function lastCompleteLocalDay(now: Date, timeZone: string): LocalDay {
  const today = localDayOf(now, timeZone);
  return localDayOf(new Date(today.start.getTime() - 1), timeZone);
}

/**
 * Measured production for the day, or null when it cannot be trusted as a
 * full day: the last sync must be after the day ended, and the readings must
 * cover at least 80 % of the day's daylight hours (a logger that uploaded
 * only part of the day would otherwise show up as an equipment loss).
 * A covered day with zero energy is kept (it is data).
 */
export function measuredDayKwh(input: {
  day: LocalDay;
  lastSyncAt: Date | null;
  totalWh: number | null;
  coveredMinutes: number | null;
  daylightHours: number;
}): number | null {
  if (!input.lastSyncAt || input.lastSyncAt < input.day.end) return null;
  if (input.totalWh === null || !Number.isFinite(input.totalWh) || input.totalWh < 0) return null;
  const covered = input.coveredMinutes ?? 0;
  if (input.daylightHours <= 0 || covered < input.daylightHours * 60 * MIN_DAYLIGHT_COVERAGE) return null;
  return Math.round(input.totalWh) / 1000;
}
