import type { PeriodWeatherHour } from "../integrations/providers/contracts/period-weather-provider.interface";

/** Daylight weather of one day, in the units the loss model already uses. */
export interface DaylightWeatherSummary {
  /** Radiation-weighted mean cloud cover over daylight hours, 0-100. */
  cloudCoverPercent: number;
  /** Highest temperature during daylight hours, °C. */
  maxTemperatureC: number;
  daylightHours: number;
}

/** Fewer complete daylight hours than this and the day has no period weather. */
export const MIN_DAYLIGHT_HOURS = 6;

/**
 * Reduce one day's hours to the loss model's weather inputs (ADR-0011).
 * Daylight = hours with radiation above 0. Every daylight hour must have all
 * three values; an hour with a missing value makes the day incomplete rather
 * than being filled in.
 */
export function summarizeDaylightWeather(hours: PeriodWeatherHour[]): DaylightWeatherSummary | null {
  const daylight = hours.filter((h) => h.ghi === null || h.ghi > 0);
  if (daylight.some((h) => h.ghi === null || h.cloudCoverPercent === null || h.temperatureC === null)) return null;
  if (daylight.length < MIN_DAYLIGHT_HOURS) return null;

  let weight = 0;
  let cloud = 0;
  let maxTemperature = Number.NEGATIVE_INFINITY;
  for (const h of daylight) {
    const ghi = h.ghi as number;
    weight += ghi;
    cloud += (h.cloudCoverPercent as number) * ghi;
    maxTemperature = Math.max(maxTemperature, h.temperatureC as number);
  }
  return {
    cloudCoverPercent: Math.min(Math.max(cloud / weight, 0), 100),
    maxTemperatureC: maxTemperature,
    daylightHours: daylight.length
  };
}
