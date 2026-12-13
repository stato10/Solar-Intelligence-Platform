/** Path of the same-origin proxy that browser code calls (see app/api/backend). */
export const BROWSER_API_BASE_PATH = "/api/backend";

/**
 * Base URL for API calls.
 *
 * - On the server (RSC, route handlers, server actions): the API itself,
 *   from API_INTERNAL_URL (e.g. http://api:3000/api/v1 inside Docker), else
 *   NEXT_PUBLIC_API_BASE_URL.
 * - In the browser: the same-origin proxy, which attaches the HttpOnly
 *   session cookie as a bearer token. Browser code never holds the token.
 */
export function getApiBaseUrl(): string {
  if (typeof window !== "undefined") {
    return BROWSER_API_BASE_PATH;
  }
  return getUpstreamApiBaseUrl();
}

/** The API's own base URL. Server-only. */
export function getUpstreamApiBaseUrl(): string {
  return (
    process.env.API_INTERNAL_URL ??
    process.env.NEXT_PUBLIC_API_BASE_URL ??
    "http://localhost:3002/api/v1"
  );
}

/** Builds an absolute URL for an API path, valid on both server and client. */
export function buildApiUrl(path: string, searchParams?: Record<string, string>): URL {
  const base = getApiBaseUrl();
  const url =
    typeof window !== "undefined"
      ? new URL(`${base}${path}`, window.location.origin)
      : new URL(`${base}${path}`);
  if (searchParams) {
    for (const [key, value] of Object.entries(searchParams)) {
      url.searchParams.append(key, value);
    }
  }
  return url;
}
