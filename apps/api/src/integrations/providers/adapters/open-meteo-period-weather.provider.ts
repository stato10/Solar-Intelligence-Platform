import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { HttpProviderBase } from "../common/http-provider.base";
import { isValidPlane, toSouthBasedAzimuth } from "../common/panel-orientation";
import { ProviderRequestMeta } from "../common/provider.types";
import {
  PeriodWeatherHour,
  PeriodWeatherInput,
  PeriodWeatherProvider
} from "../contracts/period-weather-provider.interface";

interface OpenMeteoHourlyResponse {
  hourly?: {
    time?: string[];
    cloud_cover?: Array<number | null>;
    temperature_2m?: Array<number | null>;
    shortwave_radiation?: Array<number | null>;
    global_tilted_irradiance?: Array<number | null>;
  };
}

/** The forecast API serves about three months back; older days come from the archive. */
export const FORECAST_API_MAX_PAST_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
/** HttpProviderBase's default per-request timeout. */
const DEFAULT_TIMEOUT_MS = 10_000;

const valueAt = (values: Array<number | null> | undefined, index: number): number | null => {
  const value = values?.[index];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
};

/** Pure mapping of an Open-Meteo hourly body; missing values stay null. */
export function toPeriodWeatherHours(body: OpenMeteoHourlyResponse): PeriodWeatherHour[] {
  const time = body.hourly?.time ?? [];
  return time.map((t, i) => ({
    time: t,
    cloudCoverPercent: valueAt(body.hourly?.cloud_cover, i),
    temperatureC: valueAt(body.hourly?.temperature_2m, i),
    ghi: valueAt(body.hourly?.shortwave_radiation, i),
    gti: valueAt(body.hourly?.global_tilted_irradiance, i)
  }));
}

/** Whether a day is too old for the forecast API (and must use the archive). */
export function needsArchive(date: string, now: Date): boolean {
  const day = Date.parse(`${date}T00:00:00Z`);
  return now.getTime() - day > FORECAST_API_MAX_PAST_DAYS * DAY_MS;
}

const validGeometry = (input: PeriodWeatherInput): input is PeriodWeatherInput & { tilt: number; azimuth: number } =>
  isValidPlane(input.tilt, input.azimuth);

/** Whether a day's answer has every value the loss split needs in daylight. */
function isComplete(hours: PeriodWeatherHour[], needsGti: boolean): boolean {
  if (hours.length === 0) return false;
  return hours.every(
    (h) => h.ghi !== null && (h.ghi === 0 || (h.cloudCoverPercent !== null && h.temperatureC !== null && (!needsGti || h.gti !== null)))
  );
}

/**
 * Open-Meteo hourly weather for one past local day (ADR-0011). Keyless.
 * Recent days come from the forecast API with the archive as fallback (when
 * the forecast host fails or leaves daylight values empty); older days only
 * from the archive. Both calls share one time budget (meta.timeoutMs), so a
 * slow forecast host cannot double the caller's wait. When both fail the
 * caller has no period weather and the loss split stays unavailable.
 */
@Injectable()
export class OpenMeteoPeriodWeatherProvider extends HttpProviderBase implements PeriodWeatherProvider {
  private readonly archiveBaseUrl: string;

  constructor(configService: ConfigService) {
    super("OPEN_METEO", configService.get<string>("app.openMeteo.baseUrl") ?? "https://api.open-meteo.com");
    this.archiveBaseUrl =
      configService.get<string>("app.openMeteo.archiveBaseUrl") ?? "https://archive-api.open-meteo.com";
  }

  async getDay(input: PeriodWeatherInput, meta?: ProviderRequestMeta): Promise<PeriodWeatherHour[]> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new Error("Period weather date must be YYYY-MM-DD.");
    const params = new URLSearchParams({
      latitude: String(input.latitude),
      longitude: String(input.longitude),
      start_date: input.date,
      end_date: input.date,
      timezone: input.timezone,
      hourly: "cloud_cover,temperature_2m,shortwave_radiation"
    });
    const plane = validGeometry(input);
    if (plane) {
      params.set("hourly", "cloud_cover,temperature_2m,shortwave_radiation,global_tilted_irradiance");
      params.set("tilt", String(input.tilt));
      params.set("azimuth", String(toSouthBasedAzimuth(input.azimuth)));
    }
    const archivePath = new URL("/v1/archive", this.archiveBaseUrl).toString();
    if (needsArchive(input.date, new Date())) {
      return toPeriodWeatherHours(await this.getJson<OpenMeteoHourlyResponse>(archivePath, params, meta));
    }
    const budgetMs = meta?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const startedAt = Date.now();
    let forecastError: unknown;
    let forecastHours: PeriodWeatherHour[] | null = null;
    try {
      forecastHours = toPeriodWeatherHours(await this.getJson<OpenMeteoHourlyResponse>("/v1/forecast", params, meta));
      if (isComplete(forecastHours, plane)) return forecastHours;
    } catch (error) {
      forecastError = error;
    }
    const remainingMs = budgetMs - (Date.now() - startedAt);
    try {
      if (remainingMs <= 0) throw new Error("Period weather time budget spent before the archive fallback.");
      return toPeriodWeatherHours(
        await this.getJson<OpenMeteoHourlyResponse>(archivePath, params, { ...meta, timeoutMs: remainingMs })
      );
    } catch (archiveError) {
      // An incomplete forecast is still better than nothing; the summary decides what it is worth.
      if (forecastHours) return forecastHours;
      throw forecastError ?? archiveError;
    }
  }
}
