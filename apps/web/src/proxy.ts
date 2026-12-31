import { NextRequest, NextResponse } from "next/server";
import { DEMO_SESSION_VALUE, DEMO_SITE_ID, isAccountPath, isDemoMode } from "@/lib/demo/demo-mode";
import {
  ACCESS_TOKEN_COOKIE,
  SESSION_MARKER_COOKIE,
  accessTokenCookieOptions,
  sessionMarkerCookieOptions
} from "@/lib/auth/session-cookies";

/**
 * Public demo: every visitor is on the sample site, without an account. The
 * cookies are also put on this request, so the first page already has them.
 */
function demoProxy(request: NextRequest) {
  if (isAccountPath(request.nextUrl.pathname)) {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }
  const session = {
    [ACCESS_TOKEN_COOKIE]: DEMO_SESSION_VALUE,
    [SESSION_MARKER_COOKIE]: "1",
    "sip.activeSiteId": DEMO_SITE_ID
  };
  for (const [name, value] of Object.entries(session)) request.cookies.set(name, value);
  const response = NextResponse.next({ request: { headers: request.headers } });
  response.cookies.set(ACCESS_TOKEN_COOKIE, DEMO_SESSION_VALUE, accessTokenCookieOptions);
  response.cookies.set(SESSION_MARKER_COOKIE, "1", sessionMarkerCookieOptions);
  response.cookies.set("sip.activeSiteId", DEMO_SITE_ID, sessionMarkerCookieOptions);
  return response;
}

/**
 * Upgrades sessions created before the access token became HttpOnly.
 *
 * Older builds wrote `sip.accessToken` from page JavaScript (readable by
 * scripts). Every session issued now also carries the `sip.session` marker,
 * so a token without the marker is a legacy cookie: re-issue it as
 * HttpOnly. The API still validates the token itself on every call.
 */
export function proxy(request: NextRequest) {
  if (isDemoMode()) return demoProxy(request);

  const token = request.cookies.get(ACCESS_TOKEN_COOKIE)?.value;
  const hasMarker = request.cookies.get(SESSION_MARKER_COOKIE)?.value === "1";
  if (!token || hasMarker) {
    return NextResponse.next();
  }

  const response = NextResponse.next();
  response.cookies.set(ACCESS_TOKEN_COOKIE, token, accessTokenCookieOptions);
  response.cookies.set(SESSION_MARKER_COOKIE, "1", sessionMarkerCookieOptions);
  return response;
}

export const config = {
  // Pages only; skip static assets and the API proxy.
  matcher: ["/((?!_next/|api/|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"]
};
