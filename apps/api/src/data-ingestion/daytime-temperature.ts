import type { WeatherHourlyEntry } from "../integrations/providers/contracts/weather-provider.interface";
import { formatSiteTime } from "../telemetry/connectors/site-time";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/**
 * Air temperature while the panels produce: the mean of a day's hours weighted by
 * their sun. The hour somebody opens the page must not decide the heat loss (ADR-0019).
 * - Open-Meteo: the site's local day, weighted by radiation.
 * - OpenWeather (UTC times from the current hour on, no radiation): the next 24
 *   hours, which always hold one full round of daylight, weighted by the UV index.
 * Null when the hours carry neither.
 */
export function daytimeTemperature(hours: WeatherHourlyEntry[], timeZone: string | undefined, at: Date): number | null {
  if (Number.isNaN(at.getTime())) return null;
  const today = localDay(timeZone, at);
  const byRadiation = today
    ? weightedMean(hours.filter((h) => !h.time.endsWith("Z") && h.time.startsWith(today)), (h) => h.ghi)
    : null;
  return byRadiation ?? weightedMean(hours.filter((h) => isInNextDay(h.time, at)), (h) => h.uvIndex);
}

function localDay(timeZone: string | undefined, at: Date): string | null {
  if (!timeZone) return null;
  try {
    return formatSiteTime(at, timeZone).slice(0, 10);
  } catch {
    return null;
  }
}

/** Only times with an explicit UTC mark; a local time cannot be placed without its zone. */
function isInNextDay(time: string, at: Date): boolean {
  if (!time.endsWith("Z")) return false;
  const fromNow = Date.parse(time) - at.getTime();
  return fromNow > -HOUR_MS && fromNow <= DAY_MS - HOUR_MS;
}

function weightedMean(hours: WeatherHourlyEntry[], sunOf: (hour: WeatherHourlyEntry) => number | undefined): number | null {
  let weight = 0;
  let sum = 0;
  for (const hour of hours) {
    const sun = sunOf(hour);
    if (typeof sun !== "number" || !(sun > 0) || !Number.isFinite(hour.temperature)) continue;
    weight += sun;
    sum += hour.temperature * sun;
  }
  return weight > 0 ? Math.round((sum / weight) * 10) / 10 : null;
}
