import { ProviderRequestMeta } from "../common/provider.types";

/** One local calendar day at a site (ADR-0011). */
export interface PeriodWeatherInput {
  latitude: number;
  longitude: number;
  /** YYYY-MM-DD in the site's time zone. */
  date: string;
  /** IANA zone; hourly times come back in this zone. */
  timezone: string;
}

/** One hour of observed weather. A missing provider value stays null, never a default. */
export interface PeriodWeatherHour {
  time: string;
  cloudCoverPercent: number | null;
  temperatureC: number | null;
  /** Shortwave (global horizontal) radiation, W/m², mean over the hour. */
  ghi: number | null;
}

export interface PeriodWeatherProvider {
  /** Hourly weather for one past day. Throws on an upstream failure. */
  getDay(input: PeriodWeatherInput, meta?: ProviderRequestMeta): Promise<PeriodWeatherHour[]>;
}
