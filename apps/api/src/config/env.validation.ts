import { assertValidCorsOrigins, assertValidOrigin, parseCorsOrigins } from "./cors";
import { BOOLEAN_FLAG_NAMES } from "./feature-flags";

type EnvInput = Record<string, unknown>;

function ensureNumber(name: string, value: unknown) {
  if (value === undefined || value === null || value === "") {
    return;
  }

  const parsed = Number(value);
  if (Number.isNaN(parsed)) {
    throw new Error(`${name} must be a valid number`);
  }
}

/** Vendor APIs that receive an owner's API key on every sync. */
/** Plus the ADS API, which receives the platform's CAMS token (ADR-0013). */
const VENDOR_BASE_URL_NAMES = ["PVOUTPUT_API_BASE_URL", "SOLAREDGE_API_BASE_URL", "CAMS_ADS_BASE_URL"] as const;

function isHttpsUrl(value: unknown): boolean {
  if (typeof value !== "string") return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

const textOf = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** Email alerts are optional, but half a configuration would fail silently at the first alert. */
function validateEmail(config: EnvInput) {
  const webAppUrl = textOf(config.WEB_APP_URL).replace(/\/+$/, "");
  if (webAppUrl) assertValidOrigin("WEB_APP_URL", webAppUrl);

  const user = textOf(config.SMTP_USER);
  if (!textOf(config.SMTP_HOST)) {
    if (user || textOf(config.SMTP_PASSWORD)) throw new Error("SMTP_USER and SMTP_PASSWORD need SMTP_HOST");
    return;
  }
  if (Boolean(user) !== Boolean(textOf(config.SMTP_PASSWORD))) {
    throw new Error("SMTP_USER and SMTP_PASSWORD must be set together");
  }
  if (!(textOf(config.EMAIL_FROM) || user).includes("@")) {
    throw new Error("EMAIL_FROM must be an email address when SMTP_HOST is set");
  }
  const port = Number(textOf(config.SMTP_PORT) || 587);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("SMTP_PORT must be a valid port");
}

export function validateEnv(config: EnvInput) {
  if (typeof config.JWT_SECRET !== "string" || config.JWT_SECRET.trim().length < 32) {
    throw new Error("JWT_SECRET must be set and at least 32 characters long");
  }

  const isProduction = config.NODE_ENV === "production";

  const corsOrigins = parseCorsOrigins(
    typeof config.CORS_ORIGINS === "string" ? config.CORS_ORIGINS : undefined,
    typeof config.NODE_ENV === "string" ? config.NODE_ENV : undefined
  );
  if (isProduction && corsOrigins.length === 0) {
    throw new Error("CORS_ORIGINS must list the web app origin(s) in production");
  }
  assertValidCorsOrigins(corsOrigins);

  const telemetryKey = config.TELEMETRY_ENCRYPTION_KEY;
  if (isProduction) {
    if (typeof telemetryKey !== "string" || telemetryKey.trim().length < 32) {
      throw new Error("TELEMETRY_ENCRYPTION_KEY must be set and at least 32 characters long in production");
    }
    if (telemetryKey === config.JWT_SECRET) {
      throw new Error("TELEMETRY_ENCRYPTION_KEY must differ from JWT_SECRET");
    }
  }

  // Telemetry connectors send owners' decrypted vendor keys to these hosts.
  if (isProduction) {
    for (const name of VENDOR_BASE_URL_NAMES) {
      const value = config[name];
      if (value !== undefined && value !== "" && !isHttpsUrl(value)) {
        throw new Error(`${name} must be an https URL in production`);
      }
    }
  }

  for (const flag of BOOLEAN_FLAG_NAMES) {
    const value = config[flag];
    if (value !== undefined && value !== "" && value !== "true" && value !== "false") {
      throw new Error(`${flag} must be true or false`);
    }
  }

  ensureNumber("API_PORT", config.API_PORT);
  ensureNumber("TRUST_PROXY_HOPS", config.TRUST_PROXY_HOPS);
  ensureNumber("DB_PORT", config.DB_PORT);
  ensureNumber("OPENCAGE_DEFAULT_LIMIT", config.OPENCAGE_DEFAULT_LIMIT);

  const camsBudget = config.CAMS_DAILY_REQUEST_BUDGET;
  if (camsBudget !== undefined && camsBudget !== "") {
    const parsed = Number(camsBudget);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 500) {
      throw new Error("CAMS_DAILY_REQUEST_BUDGET must be an integer from 1 to 500 (ADS allows 500 a day)");
    }
  }

  const irradianceSource = config.PERIOD_IRRADIANCE_SOURCE;
  if (irradianceSource !== undefined && irradianceSource !== "" && irradianceSource !== "open_meteo" && irradianceSource !== "cams") {
    throw new Error("PERIOD_IRRADIANCE_SOURCE must be open_meteo or cams");
  }
  if (irradianceSource === "cams" && (typeof config.CAMS_ADS_API_KEY !== "string" || config.CAMS_ADS_API_KEY.trim() === "")) {
    throw new Error("PERIOD_IRRADIANCE_SOURCE=cams needs CAMS_ADS_API_KEY");
  }

  validateEmail(config);

  if (
    config.SOLAR_PROVIDER_MODE !== undefined &&
    config.SOLAR_PROVIDER_MODE !== "auto" &&
    config.SOLAR_PROVIDER_MODE !== "real" &&
    config.SOLAR_PROVIDER_MODE !== "mock"
  ) {
    throw new Error("SOLAR_PROVIDER_MODE must be auto, real, or mock");
  }

  if (
    config.WEATHER_PRIMARY_PROVIDER !== undefined &&
    config.WEATHER_PRIMARY_PROVIDER !== "open_meteo" &&
    config.WEATHER_PRIMARY_PROVIDER !== "openweather"
  ) {
    throw new Error("WEATHER_PRIMARY_PROVIDER must be open_meteo or openweather");
  }

  if (
    config.GEOLOCATION_PROVIDER_MODE !== undefined &&
    config.GEOLOCATION_PROVIDER_MODE !== "auto" &&
    config.GEOLOCATION_PROVIDER_MODE !== "real" &&
    config.GEOLOCATION_PROVIDER_MODE !== "mock"
  ) {
    throw new Error("GEOLOCATION_PROVIDER_MODE must be auto, real, or mock");
  }

  return config;
}
