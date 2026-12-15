/**
 * Pure helpers behind the sidebar site selector (kept out of the component
 * so they can be tested without a browser).
 */

export interface ActiveSiteChoice {
  /** The site the app should treat as active, or null when the user has none. */
  siteId: string | null;
  /** True when the cookie was missing or pointed at a site the user doesn't own. */
  repaired: boolean;
}

/** Pick the active site from the cookie, falling back to the user's first site. */
export function resolveActiveSiteId(
  siteIds: ReadonlyArray<string>,
  cookieSiteId: string | null,
): ActiveSiteChoice {
  if (cookieSiteId && siteIds.includes(cookieSiteId)) {
    return { siteId: cookieSiteId, repaired: false };
  }
  if (siteIds.length === 0) {
    return { siteId: cookieSiteId, repaired: false };
  }
  return { siteId: siteIds[0], repaired: true };
}

/**
 * The selector lives in the app shell, which stays mounted across client
 * navigations (sign-in, sign-out). It must load the site list again whenever
 * the session it loaded for differs from the current one.
 */
export function needsSiteReload(loadedForSession: boolean | null, hasSession: boolean): boolean {
  return loadedForSession !== hasSession;
}

/**
 * React key for the Settings forms. Their fields hold client state seeded from
 * the server's values, so switching site must remount them, or the previous
 * site's values would stay on screen and be saved onto the new site.
 */
export function settingsFormKey(siteId: string | null | undefined): string {
  return siteId ? `site:${siteId}` : "site:none";
}
