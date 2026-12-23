import { localDayOf, type LocalDay } from "../telemetry/connectors/site-time";
import type { DaylightWeatherSummary } from "../data-ingestion/period-weather";
import { coversDaylight, type CoveredInterval } from "../performance/production-gap";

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

/** The last full local calendar day before `now` at the site. */
export function lastCompleteLocalDay(now: Date, timeZone: string): LocalDay {
  const today = localDayOf(now, timeZone);
  return localDayOf(new Date(today.start.getTime() - 1), timeZone);
}

/**
 * Measured production for the day, or null when it cannot be trusted as a
 * full day: the last sync must be after the day ended, and the readings must
 * cover the daylight (a logger that uploaded only part of the day would
 * otherwise show up as an equipment loss). A covered day with zero energy is
 * kept (it is data).
 */
export function measuredDayKwh(input: {
  day: LocalDay;
  lastSyncAt: Date | null;
  readings: Array<CoveredInterval & { productionWh: number }>;
  latitude: number;
  longitude: number;
}): number | null {
  const { day, lastSyncAt, readings, latitude, longitude } = input;
  if (!lastSyncAt || lastSyncAt < day.end) return null;
  if (!coversDaylight(readings, day, latitude, longitude)) return null;
  const totalWh = readings.reduce((sum, r) => sum + r.productionWh, 0);
  return Number.isFinite(totalWh) && totalWh >= 0 ? Math.round(totalWh) / 1000 : null;
}
