import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { HttpProviderBase } from "../common/http-provider.base";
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
  };
}

/** The forecast API serves about three months back; older days come from the archive. */
export const FORECAST_API_MAX_PAST_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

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
    ghi: valueAt(body.hourly?.shortwave_radiation, i)
  }));
}

/** Whether a day is too old for the forecast API (and must use the archive). */
export function needsArchive(date: string, now: Date): boolean {
  const day = Date.parse(`${date}T00:00:00Z`);
  return now.getTime() - day > FORECAST_API_MAX_PAST_DAYS * DAY_MS;
}

/**
 * Open-Meteo hourly weather for one past local day (ADR-0011). Keyless.
 * Single source: when it fails, the caller has no period weather and the loss
 * split stays unavailable, which is the fallback.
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
    const archive = needsArchive(input.date, new Date());
    const path = archive ? new URL("/v1/archive", this.archiveBaseUrl).toString() : "/v1/forecast";
    const body = await this.getJson<OpenMeteoHourlyResponse>(path, params, meta);
    return toPeriodWeatherHours(body);
  }
}
