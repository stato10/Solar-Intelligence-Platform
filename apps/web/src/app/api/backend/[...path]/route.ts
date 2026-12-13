import { NextRequest, NextResponse } from "next/server";
import { getUpstreamApiBaseUrl } from "@/lib/api/env";
import {
  ACCESS_TOKEN_COOKIE,
  SESSION_MARKER_COOKIE,
  accessTokenCookieOptions,
  sessionMarkerCookieOptions
} from "@/lib/auth/session-cookies";

/**
 * Same-origin proxy from the browser to the API (backend-for-frontend).
 *
 * The browser never holds the JWT: this handler reads it from the HttpOnly
 * `sip.accessToken` cookie and forwards it as a bearer token. Login and
 * register responses are intercepted to set that cookie and strip the token
 * from the body; logout revokes the token on the API and clears the cookies.
 *
 * CSRF: the cookie is SameSite=Lax, and state-changing requests must also
 * come from this origin (checked via Origin / Sec-Fetch-Site).
 */

export const dynamic = "force-dynamic";

const SESSION_ISSUING_PATHS = new Set(["auth/login", "auth/register"]);
const LOGOUT_PATH = "auth/logout";
const SAFE_METHODS = new Set(["GET", "HEAD"]);
/** Request headers forwarded upstream; everything else (cookies included) is dropped. */
const FORWARDED_REQUEST_HEADERS = ["content-type", "accept", "x-correlation-id"];
/** Response headers passed back to the browser. */
const FORWARDED_RESPONSE_HEADERS = ["content-type", "x-correlation-id", "retry-after"];

type RouteContext = { params: Promise<{ path: string[] }> };

function isSameOriginRequest(request: NextRequest): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite) {
    return fetchSite === "same-origin";
  }
  const origin = request.headers.get("origin");
  return origin !== null && origin === request.nextUrl.origin;
}

function jsonError(status: number, message: string) {
  return NextResponse.json({ success: false, message }, { status });
}

async function handle(request: NextRequest, context: RouteContext): Promise<NextResponse> {
  const { path } = await context.params;
  const apiPath = path.map(encodeURIComponent).join("/");
  const method = request.method.toUpperCase();

  if (!SAFE_METHODS.has(method) && !isSameOriginRequest(request)) {
    return jsonError(403, "Cross-site request rejected");
  }

  const upstreamUrl = new URL(`${getUpstreamApiBaseUrl()}/${apiPath}`);
  upstreamUrl.search = request.nextUrl.search;

  const headers = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const token = request.cookies.get(ACCESS_TOKEN_COOKIE)?.value;
  if (token) {
    headers.set("authorization", `Bearer ${token}`);
  }

  let upstream: Response | null = null;
  try {
    upstream = await fetch(upstreamUrl, {
      method,
      headers,
      body: SAFE_METHODS.has(method) ? undefined : await request.arrayBuffer(),
      cache: "no-store",
      redirect: "manual"
    });
  } catch {
    if (apiPath !== LOGOUT_PATH) return jsonError(502, "API unavailable");
  }

  if (apiPath === LOGOUT_PATH) {
    // Clear the browser session even if the API call failed.
    const response = NextResponse.json({ success: true, data: { loggedOut: true } });
    response.cookies.set(ACCESS_TOKEN_COOKIE, "", { ...accessTokenCookieOptions, maxAge: 0 });
    response.cookies.set(SESSION_MARKER_COOKIE, "", { ...sessionMarkerCookieOptions, maxAge: 0 });
    return response;
  }

  if (!upstream) return jsonError(502, "API unavailable");

  if (SESSION_ISSUING_PATHS.has(apiPath) && upstream.ok) {
    return issueSession(upstream);
  }

  const responseHeaders = new Headers();
  for (const name of FORWARDED_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  const response = new NextResponse(upstream.body, {
    status: upstream.status,
    headers: responseHeaders
  });
  if (upstream.status === 401 && token) {
    // The token was revoked or expired: drop the dead session.
    response.cookies.set(ACCESS_TOKEN_COOKIE, "", { ...accessTokenCookieOptions, maxAge: 0 });
    response.cookies.set(SESSION_MARKER_COOKIE, "", { ...sessionMarkerCookieOptions, maxAge: 0 });
  }
  return response;
}

/** Moves the access token from the response body into the HttpOnly cookie. */
async function issueSession(upstream: Response): Promise<NextResponse> {
  const payload = (await upstream.json()) as {
    success?: boolean;
    data?: { accessToken?: unknown; [key: string]: unknown };
    [key: string]: unknown;
  };
  const accessToken = payload.data?.accessToken;
  if (!payload.success || typeof accessToken !== "string") {
    // e.g. "User already exists": pass through unchanged.
    return NextResponse.json(payload, { status: upstream.status });
  }

  const { accessToken: _omitted, ...dataWithoutToken } = payload.data ?? {};
  void _omitted;
  const response = NextResponse.json(
    { ...payload, data: dataWithoutToken },
    { status: upstream.status }
  );
  response.cookies.set(ACCESS_TOKEN_COOKIE, accessToken, accessTokenCookieOptions);
  response.cookies.set(SESSION_MARKER_COOKIE, "1", sessionMarkerCookieOptions);
  return response;
}

export {
  handle as GET,
  handle as POST,
  handle as PATCH,
  handle as PUT,
  handle as DELETE
};
