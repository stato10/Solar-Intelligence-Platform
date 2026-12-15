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

/** Who the site list belongs to: "signed-out", or the signed-in user (id when known). */
export function sessionKey(hasSession: boolean, storedAuthUser: string | null): string {
  if (!hasSession) return "signed-out";
  try {
    const user: unknown = storedAuthUser ? JSON.parse(storedAuthUser) : null;
    if (user && typeof user === "object" && "id" in user && typeof user.id === "string") {
      return `user:${user.id}`;
    }
  } catch {
    // Unreadable stored profile: fall through to the generic key.
  }
  return "signed-in";
}

export interface SiteListState {
  /** sessionKey() the current list was loaded for; null = not loaded. */
  loadedFor: string | null;
  siteIds: ReadonlyArray<string>;
}

/**
 * The selector lives in the app shell, which stays mounted across client
 * navigations (sign-in, sign-out, onboarding). Load the list again when it
 * belongs to another session or user, or while it may be out of date: a
 * signed-in user with no sites yet (onboarding), or an active-site cookie
 * that names a site missing from the list (a site added since).
 */
export function needsSiteReload(
  list: SiteListState,
  currentSessionKey: string,
  cookieSiteId: string | null,
): boolean {
  if (list.loadedFor !== currentSessionKey) return true;
  if (currentSessionKey === "signed-out") return false;
  if (list.siteIds.length === 0) return true;
  return cookieSiteId !== null && !list.siteIds.includes(cookieSiteId);
}

/**
 * React key for the Settings forms. Their fields hold client state seeded from
 * the server's values, so switching site must remount them, or the previous
 * site's values would stay on screen and be saved onto the new site.
 */
export function settingsFormKey(siteId: string | null | undefined): string {
  return siteId ? `site:${siteId}` : "site:none";
}
