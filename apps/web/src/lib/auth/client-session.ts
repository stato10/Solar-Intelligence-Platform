import { SESSION_MARKER_COOKIE } from "./session-cookies";

/**
 * True when the browser has a signed-in session. The access token itself is
 * HttpOnly and never visible here; this reads the non-secret marker cookie.
 */
export function hasClientSession(): boolean {
  if (typeof document === "undefined") return false;
  return document.cookie
    .split("; ")
    .some((part) => part === `${SESSION_MARKER_COOKIE}=1`);
}
