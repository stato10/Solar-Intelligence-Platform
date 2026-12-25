import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { HttpProviderBase } from "../common/http-provider.base";

interface OpenMeteoAirResponse {
  hourly?: {
    time?: string[];
    temperature_2m?: Array<number | null>;
    wind_speed_10m?: Array<number | null>;
  };
}

/** Air at one instant. */
export interface AirSample {
  temperatureC: number;
  /** At 10 m, m/s. */
  windMs: number;
}

/** Several years of hourly values are about 0.8 MB. */
const TIMEOUT_MS = 60_000;

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/**
 * Past air temperature and wind from the Open-Meteo archive, for the panel
 * temperature of a typical year (ADR-0020); CAMS has neither.
 */
@Injectable()
export class OpenMeteoAirHistoryProvider extends HttpProviderBase {
  constructor(configService: ConfigService) {
    super(
      "OPEN_METEO",
      configService.get<string>("app.openMeteo.archiveBaseUrl") ?? "https://archive-api.open-meteo.com"
    );
  }

  /** Samples by UTC instant (epoch ms); an hour with a missing value is left out. */
  async hours(input: { latitude: number; longitude: number; first: string; last: string }): Promise<Map<number, AirSample>> {
    const body = await this.getJson<OpenMeteoAirResponse>(
      "/v1/archive",
      new URLSearchParams({
        latitude: String(input.latitude),
        longitude: String(input.longitude),
        start_date: input.first,
        end_date: input.last,
        hourly: "temperature_2m,wind_speed_10m",
        wind_speed_unit: "ms",
        timezone: "GMT"
      }),
      undefined,
      { timeoutMs: TIMEOUT_MS }
    );
    const samples = new Map<number, AirSample>();
    (body.hourly?.time ?? []).forEach((time, i) => {
      const instant = Date.parse(`${time}:00Z`);
      const temperatureC = body.hourly?.temperature_2m?.[i];
      const windMs = body.hourly?.wind_speed_10m?.[i];
      if (Number.isFinite(instant) && isNumber(temperatureC) && isNumber(windMs)) samples.set(instant, { temperatureC, windMs });
    });
    return samples;
  }
}
