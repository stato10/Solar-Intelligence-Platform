/**
 * Session cookie names and options, shared by the backend proxy route and
 * the request proxy (src/proxy.ts).
 *
 * - `sip.accessToken`: the API's JWT. HttpOnly, so page scripts (and any
 *   XSS) can never read it. Only server code and the /api/backend proxy
 *   attach it to API calls.
 * - `sip.session`: a non-secret "1" marker that client components read to
 *   know whether someone is signed in.
 */
export const ACCESS_TOKEN_COOKIE = "sip.accessToken";
export const SESSION_MARKER_COOKIE = "sip.session";

/** Matches the API's access-token lifetime (7 days). */
export const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

/**
 * Secure in production. Set SESSION_COOKIE_SECURE=false only to run a
 * production build over plain HTTP on a private network (browsers already
 * accept Secure cookies on http://localhost).
 */
const secure =
  process.env.SESSION_COOKIE_SECURE === "false"
    ? false
    : process.env.NODE_ENV === "production";

export const accessTokenCookieOptions = {
  httpOnly: true,
  secure,
  sameSite: "lax" as const,
  path: "/",
  maxAge: SESSION_MAX_AGE_SECONDS
};

export const sessionMarkerCookieOptions = {
  httpOnly: false,
  secure,
  sameSite: "lax" as const,
  path: "/",
  maxAge: SESSION_MAX_AGE_SECONDS
};
