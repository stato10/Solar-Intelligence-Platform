import type { IrradianceSource, PeriodWeatherHour } from "../integrations/providers/contracts/period-weather-provider.interface";

/** Daylight weather of one day, in the units the loss model already uses. */
export interface DaylightWeatherSummary {
  /** Radiation-weighted mean cloud cover over daylight hours, 0-100. */
  cloudCoverPercent: number;
  /** Highest temperature during daylight hours, °C. */
  maxTemperatureC: number;
  daylightHours: number;
  /**
   * Plane-of-array irradiation of the day, kWh/m², already reduced by the
   * hourly cell-temperature loss (see effectiveHourKwhM2). Null when the
   * panel orientation was unknown or an hour had no plane irradiance.
   */
  effectiveIrradiationKwhM2: number | null;
  /** Source of the irradiance when the hours name one (ADR-0013); shown as attribution. */
  irradianceSource?: IrradianceSource;
  /** Set while a better irradiance answer is still pending (ADR-0013). */
  provisional?: true;
}

/** Fewer complete daylight hours than this and the day has no period weather. */
export const MIN_DAYLIGHT_HOURS = 6;

/** Power temperature coefficient of crystalline silicon, per °C from 25 °C. */
export const TEMPERATURE_COEFFICIENT = -0.004;
/** Cell heating over ambient per W/m² (NOCT model: about 25 °C at 800 W/m²). */
export const CELL_HEATING_C_PER_WM2 = 0.03;

/**
 * One hour's plane irradiation in kWh/m², scaled by that hour's temperature
 * loss (or gain below 25 °C). Same coefficient as PVGIS uses for crystalline Si.
 */
export function effectiveHourKwhM2(gti: number, ambientC: number): number {
  const cellC = ambientC + CELL_HEATING_C_PER_WM2 * gti;
  return (gti / 1000) * (1 + TEMPERATURE_COEFFICIENT * (cellC - 25));
}

/**
 * Reduce one day's hours to the loss model's weather inputs (ADR-0011).
 * Daylight = hours with radiation above 0. Every daylight hour must have all
 * three values; an hour with a missing value makes the day incomplete rather
 * than being filled in. Plane irradiance is optional: when any daylight hour
 * lacks it, effectiveIrradiationKwhM2 is null.
 */
export function summarizeDaylightWeather(hours: PeriodWeatherHour[]): DaylightWeatherSummary | null {
  const daylight = hours.filter((h) => h.ghi === null || h.ghi > 0);
  if (daylight.some((h) => h.ghi === null || h.cloudCoverPercent === null || h.temperatureC === null)) return null;
  if (daylight.length < MIN_DAYLIGHT_HOURS) return null;

  let weight = 0;
  let cloud = 0;
  let maxTemperature = Number.NEGATIVE_INFINITY;
  let irradiation: number | null = 0;
  for (const h of daylight) {
    const ghi = h.ghi as number;
    weight += ghi;
    cloud += (h.cloudCoverPercent as number) * ghi;
    maxTemperature = Math.max(maxTemperature, h.temperatureC as number);
    irradiation =
      irradiation === null || h.gti === null || h.gti < 0 ? null : irradiation + effectiveHourKwhM2(h.gti, h.temperatureC as number);
  }
  const source = daylight[0].irradianceSource;
  return {
    cloudCoverPercent: Math.min(Math.max(cloud / weight, 0), 100),
    maxTemperatureC: maxTemperature,
    daylightHours: daylight.length,
    effectiveIrradiationKwhM2: irradiation === null ? null : Math.max(irradiation, 0),
    ...(source && daylight.every((h) => h.irradianceSource === source) ? { irradianceSource: source } : {}),
    ...(hours.some((h) => h.provisional) ? { provisional: true as const } : {})
  };
}

/**
 * Angle-of-incidence reflection loss. PVGIS applies it to the typical-day
 * expectation (about 2.5-3.5 % for fixed tilted crystalline Si) on top of the
 * user's system losses, so the baseline must too or every healthy day would
 * show a phantom equipment loss of that size. Spectral and low-light effects
 * are left out (about ±1 %); see TECH_DEBT X15 for calibration.
 */
export const REFLECTION_LOSS = 0.03;

/**
 * What the system should have produced under the day's actual weather
 * (ADR-0011 amendment): DC capacity x temperature-corrected plane
 * irradiation x (1 - reflection) x (1 - system losses). An approximation of
 * the PVGIS model behind the typical-day expectation, so expected - baseline
 * is the weather's share.
 */
export function weatherAdjustedDayKwh(input: {
  systemSizeKw: number;
  lossPercent: number;
  effectiveIrradiationKwhM2: number | null;
}): number | null {
  const { systemSizeKw, lossPercent, effectiveIrradiationKwhM2: h } = input;
  if (h === null || !Number.isFinite(h) || h < 0) return null;
  if (!Number.isFinite(systemSizeKw) || systemSizeKw <= 0) return null;
  if (!Number.isFinite(lossPercent) || lossPercent < 0 || lossPercent >= 100) return null;
  return systemSizeKw * h * (1 - REFLECTION_LOSS) * (1 - lossPercent / 100);
}
