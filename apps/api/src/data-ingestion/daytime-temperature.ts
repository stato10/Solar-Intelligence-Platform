import type { WeatherHourlyEntry } from "../integrations/providers/contracts/weather-provider.interface";
import { formatSiteTime } from "../telemetry/connectors/site-time";

/**
 * Air temperature while the panels produce on the site's local day: the mean of
 * the day's hours weighted by their radiation. The hour somebody opens the page
 * must not decide the heat loss (ADR-0019). Null when the day's hours carry no
 * radiation (OpenWeather) or the site's time zone is unknown.
 */
export function daytimeTemperature(hours: WeatherHourlyEntry[], timeZone: string | undefined, at: Date): number | null {
  if (!timeZone || Number.isNaN(at.getTime())) return null;
  let today: string;
  try {
    today = formatSiteTime(at, timeZone).slice(0, 10);
  } catch {
    return null;
  }
  let weight = 0;
  let sum = 0;
  for (const { time, ghi, temperature } of hours) {
    if (!time.startsWith(today) || typeof ghi !== "number" || !(ghi > 0) || !Number.isFinite(temperature)) continue;
    weight += ghi;
    sum += temperature * ghi;
  }
  return weight > 0 ? Math.round((sum / weight) * 10) / 10 : null;
}
