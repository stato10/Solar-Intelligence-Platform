import { ProviderRequestMeta } from "../common/provider.types";

/** One local calendar day at a site (ADR-0011). */
export interface PeriodWeatherInput {
  latitude: number;
  longitude: number;
  /** YYYY-MM-DD in the site's time zone. */
  date: string;
  /** IANA zone; hourly times come back in this zone. */
  timezone: string;
  /** Panel tilt from horizontal, degrees. With azimuth, asks for plane-of-array irradiance. */
  tilt?: number;
  /** Panel azimuth from north, degrees (180 = south). */
  azimuth?: number;
}

/** One hour of observed weather. A missing provider value stays null, never a default. */
export interface PeriodWeatherHour {
  time: string;
  cloudCoverPercent: number | null;
  temperatureC: number | null;
  /** Shortwave (global horizontal) radiation, W/m², mean over the hour. */
  ghi: number | null;
  /** Irradiance on the panel plane (GTI), W/m², mean over the hour. Null when not asked for or missing. */
  gti: number | null;
  /** Where ghi/gti came from (ADR-0013). Absent = Open-Meteo. */
  irradianceSource?: IrradianceSource;
  /**
   * True when a better irradiance source was asked for but is not ready yet
   * (a CAMS job is queued). The caller should not cache such a day.
   */
  provisional?: boolean;
}

export type IrradianceSource = "open_meteo" | "cams";

export interface PeriodWeatherProvider {
  /** Hourly weather for one past day. Throws on an upstream failure. */
  getDay(input: PeriodWeatherInput, meta?: ProviderRequestMeta): Promise<PeriodWeatherHour[]>;
}
