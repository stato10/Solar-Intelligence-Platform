/** Origins allowed when CORS_ORIGINS is unset outside production (local web dev server). */
const DEV_DEFAULT_ORIGINS = ["http://localhost:3001", "http://127.0.0.1:3001"];

/**
 * Parses CORS_ORIGINS (comma-separated exact origins, e.g.
 * "https://app.example.com,https://www.example.com").
 *
 * Outside production an empty value falls back to the local web dev server.
 * In production an empty value is rejected by env validation, so the API
 * never answers cross-origin requests from arbitrary sites.
 */
export function parseCorsOrigins(raw: string | undefined, nodeEnv: string | undefined): string[] {
  const origins = (raw ?? "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter((origin) => origin.length > 0);
  if (origins.length > 0) {
    return origins;
  }
  return nodeEnv === "production" ? [] : DEV_DEFAULT_ORIGINS;
}

/** Throws if a configured origin is not a bare http(s) origin. */
export function assertValidOrigin(name: string, origin: string): void {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    throw new Error(`${name} entry "${origin}" is not a valid URL`);
  }
  if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.origin !== origin) {
    throw new Error(`${name} entry "${origin}" must be a bare origin like https://app.example.com`);
  }
}

export function assertValidCorsOrigins(origins: string[]): void {
  for (const origin of origins) assertValidOrigin("CORS_ORIGINS", origin);
}
