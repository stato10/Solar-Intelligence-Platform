import { NextRequest, NextResponse } from "next/server";
import {
  ACCESS_TOKEN_COOKIE,
  SESSION_MARKER_COOKIE,
  accessTokenCookieOptions,
  sessionMarkerCookieOptions
} from "@/lib/auth/session-cookies";

/**
 * Upgrades sessions created before the access token became HttpOnly.
 *
 * Older builds wrote `sip.accessToken` from page JavaScript (readable by
 * scripts). Every session issued now also carries the `sip.session` marker,
 * so a token without the marker is a legacy cookie: re-issue it as
 * HttpOnly. The API still validates the token itself on every call.
 */
export function proxy(request: NextRequest) {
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
