"use client";

import { useEffect } from "react";

const LEGACY_TOKEN_STORAGE_KEY = "sip.accessToken";

/**
 * Removes the access token that older builds kept in localStorage, where any
 * script could read it. The session now lives only in an HttpOnly cookie.
 */
export function LegacyTokenCleanup() {
  useEffect(() => {
    try {
      window.localStorage.removeItem(LEGACY_TOKEN_STORAGE_KEY);
    } catch {
      // localStorage can throw in private mode; nothing to clean up then.
    }
  }, []);

  return null;
}
