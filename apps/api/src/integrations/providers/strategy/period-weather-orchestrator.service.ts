import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { CamsLocalHour, toCamsLocalHours } from "../adapters/cams-irradiance";
import { CamsIrradianceService } from "../adapters/cams-irradiance.service";
import { OpenMeteoPeriodWeatherProvider } from "../adapters/open-meteo-period-weather.provider";
import { isValidPlane } from "../common/panel-orientation";
import { ProviderRequestMeta } from "../common/provider.types";
import {
  IrradianceSource,
  PeriodWeatherHour,
  PeriodWeatherInput,
  PeriodWeatherProvider
} from "../contracts/period-weather-provider.interface";

export const IRRADIANCE_SOURCES: readonly IrradianceSource[] = ["open_meteo", "cams"];

const isDaylight = (h: PeriodWeatherHour) => h.ghi === null || h.ghi > 0;

/**
 * Open-Meteo hours with CAMS irradiance in place of theirs, or null when CAMS
 * does not cover every daylight hour. Temperature and cloud cover stay
 * Open-Meteo's (CAMS has neither). A night hour without a CAMS value stays as
 * it is; a daylight hour without one makes CAMS unusable for the day.
 */
export function mergeCamsIrradiance(hours: PeriodWeatherHour[], cams: CamsLocalHour[]): PeriodWeatherHour[] | null {
  const byTime = new Map(cams.map((h) => [h.time, h]));
  const merged: PeriodWeatherHour[] = [];
  for (const h of hours) {
    const match = byTime.get(h.time);
    if (match) {
      merged.push({ ...h, ghi: match.ghi, gti: match.gti, irradianceSource: "cams" });
    } else if (h.ghi === 0) {
      merged.push({ ...h, irradianceSource: "cams" });
    } else {
      return null;
    }
  }
  return merged.some((h) => (h.ghi ?? 0) > 0) ? merged : null;
}

/** Whether every daylight hour has plane irradiance. */
function hasCompleteGti(hours: PeriodWeatherHour[]): boolean {
  const daylight = hours.filter(isDaylight);
  return daylight.length > 0 && daylight.every((h) => h.ghi !== null && h.gti !== null);
}

/**
 * Period weather with two irradiance sources (ADR-0013). Open-Meteo always
 * supplies the hours (temperature, cloud cover). Irradiance:
 * - `open_meteo` (default): Open-Meteo's; cached CAMS only fills a day whose
 *   daylight plane irradiance is incomplete, and such a day queues a CAMS job.
 * - `cams`: cached CAMS whenever it covers the day; otherwise a job is queued
 *   and Open-Meteo's irradiance is used for now (marked provisional).
 * Never waits for CAMS.
 */
@Injectable()
export class PeriodWeatherOrchestratorService implements PeriodWeatherProvider {
  readonly preferred: IrradianceSource;

  constructor(
    configService: ConfigService,
    private readonly openMeteo: OpenMeteoPeriodWeatherProvider,
    private readonly cams: CamsIrradianceService
  ) {
    const configured = configService.get<string>("app.periodIrradianceSource");
    this.preferred = IRRADIANCE_SOURCES.includes(configured as IrradianceSource) ? (configured as IrradianceSource) : "open_meteo";
  }

  async getDay(input: PeriodWeatherInput, meta?: ProviderRequestMeta): Promise<PeriodWeatherHour[]> {
    const hours = await this.openMeteo.getDay(input, meta);
    if (!isValidPlane(input.tilt, input.azimuth) || !this.cams.enabled) return hours;

    const openMeteoComplete = hasCompleteGti(hours);
    if (this.preferred === "open_meteo" && openMeteoComplete) return hours;

    const request = { latitude: input.latitude, longitude: input.longitude, date: input.date, timezone: input.timezone };
    const cached = this.cams.cached(request);
    if (cached) {
      const local = toCamsLocalHours(cached, { ...request }, { tilt: input.tilt as number, azimuth: input.azimuth as number });
      const merged = mergeCamsIrradiance(hours, local);
      if (merged) return merged;
      // CAMS answered but left a daylight gap: Open-Meteo is all there is for this day.
      return hours;
    }
    // Provisional only while a job is really pending; otherwise the day is final as it is.
    const pending = this.cams.request(request);
    return this.preferred === "cams" && pending ? hours.map((h) => ({ ...h, provisional: true })) : hours;
  }
}
