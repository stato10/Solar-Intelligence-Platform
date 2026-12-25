"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Popover } from "radix-ui";
import { ChevronDown, MapPin, Check, Circle, Loader2 } from "lucide-react";
import { fetchUserSites } from "@/lib/api/sites";
import { ApiHttpError } from "@/lib/api/client";
import type { Site } from "@/lib/contracts/onboarding";
import { setActiveSite } from "@/app/actions";
import { clearSubstateMirror } from "@/components/dashboard/SubstateBridge";
import { cn } from "@/lib/utils";
import { hasClientSession } from "@/lib/auth/client-session";
import {
  needsSiteReload,
  resolveActiveSiteId,
  sessionKey,
  type SiteListState,
} from "@/lib/sites/active-site";

const AUTH_USER_KEY = "sip.authUser";

/** The signed-in user's public profile, stored by the sign-in form (no token). */
function readStoredAuthUser(): string | null {
  try {
    return window.localStorage.getItem(AUTH_USER_KEY);
  } catch {
    return null;
  }
}

function getCookieValue(name: string) {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp("(^| )" + name + "=([^;]+)"));
  if (match) return match[2];
  return null;
}

/**
 * Read the substate cookie that the dashboard mirrors on every render.
 * "live" → the active site has fresh telemetry; anything else → not.
 *
 * Per docs/redesign/09-sidebar-shell.md §7, the dropdown shows a small
 * connection chip per site. We only know the active site's substate
 * without a per-site fetch, so non-active sites get a muted neutral chip.
 */
function readActiveSubstate(): string | null {
  return getCookieValue("sip.substate");
}

interface SiteSelectorProps {
  /** Called with true while a switch re-renders the page, false when done. */
  onSwitchingChange?: (switching: boolean) => void;
}

export function SiteSelector({ onSwitchingChange }: SiteSelectorProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [sites, setSites] = useState<Site[]>([]);
  const [activeSiteId, setActiveSiteId] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSwitching, startSwitch] = useTransition();
  // Which session the current list was loaded for. The app shell stays
  // mounted through sign-in, onboarding and sign-out, so every navigation
  // re-checks whether the list must be loaded again (see needsSiteReload).
  const listState = useRef<SiteListState>({ loadedFor: null, siteIds: [] });

  useEffect(() => {
    onSwitchingChange?.(isSwitching);
  }, [isSwitching, onSwitchingChange]);

  useEffect(() => {
    const hasSession = hasClientSession();
    const currentKey = sessionKey(hasSession, readStoredAuthUser());
    if (!needsSiteReload(listState.current, currentKey, getCookieValue("sip.activeSiteId"))) return;
    const otherSession = listState.current.loadedFor !== currentKey;
    listState.current = { loadedFor: currentKey, siteIds: [] };
    let cancelled = false;
    let finished = false;

    async function loadSites() {
      if (otherSession) {
        // Never show one account's sites to another while the list loads.
        setSites([]);
        setActiveSiteId(null);
      }
      if (!hasSession) {
        setSites([]);
        setActiveSiteId(null);
        setIsLoading(false);
        finished = true;
        return;
      }

      try {
        const userSites = await fetchUserSites();
        if (cancelled) return;
        listState.current = { loadedFor: currentKey, siteIds: userSites.map((s) => s.id) };
        setSites(userSites);

        const choice = resolveActiveSiteId(
          userSites.map((s) => s.id),
          getCookieValue("sip.activeSiteId"),
        );
        setActiveSiteId(choice.siteId);

        if (choice.repaired && choice.siteId) {
          // Persist the repaired cookie, then re-render server components so
          // pages aggregate the real site instead of the demo fallback.
          try {
            await setActiveSite(choice.siteId);
            if (!cancelled) router.refresh();
          } catch {
            // Non-fatal: the next navigation will retry.
          }
        }
      } catch (error) {
        if (cancelled) return;
        // Allow a retry on the next navigation.
        listState.current = { loadedFor: null, siteIds: [] };
        // A 401 means the session expired; the backend proxy has already
        // cleared the session cookies, so there is nothing to clean up here.
        if (!(error instanceof ApiHttpError && error.status === 401)) {
          console.warn("Could not load user sites via SiteSelector:", error);
        }
      } finally {
        finished = true;
        if (!cancelled) setIsLoading(false);
      }
    }
    loadSites();
    return () => {
      cancelled = true;
      // A load cut off by navigation must run again on the next pass.
      if (!finished && listState.current.loadedFor === currentKey) {
        listState.current = { loadedFor: null, siteIds: [] };
      }
    };
    // Re-checked on every navigation; `router` is a stable instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  if (isLoading || sites.length === 0) {
    return null;
  }

  const activeSite = sites.find((s) => s.id === activeSiteId) || sites[0];
  const activeSubstate = readActiveSubstate();
  const activeIsLive = activeSubstate === "live";

  function handleSelectSite(siteId: string) {
    setIsOpen(false);
    if (siteId === activeSiteId) return;

    const previousSiteId = activeSiteId;
    setActiveSiteId(siteId);
    // `isSwitching` drives the loading state. Work after an `await` is not
    // part of the outer transition, so the refresh gets its own: it stays
    // pending until the new site's server components have rendered.
    startSwitch(async () => {
      try {
        await setActiveSite(siteId);
        clearSubstateMirror();
        startSwitch(() => router.refresh());
      } catch (error) {
        setActiveSiteId(previousSiteId);
        console.warn("Could not switch site:", error);
      }
    });
  }

  return (
    <Popover.Root open={isOpen} onOpenChange={setIsOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-haspopup="listbox"
          aria-busy={isSwitching}
          aria-label={`Active site: ${activeSite.siteName}. Click to switch.`}
          className={cn(
            "group flex w-full items-center gap-3 rounded-xl border bg-card/80 p-3 text-left transition-colors",
            "border-border/60 hover:border-border hover:bg-muted/60",
            isOpen && "border-border bg-muted/60",
          )}
        >
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted/60 text-muted-foreground">
            {isSwitching ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <MapPin className="size-4" aria-hidden />
            )}
          </div>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-semibold leading-tight text-foreground">
              {activeSite.siteName}
            </span>
            <span className="truncate text-sm leading-tight text-muted-foreground">
              {isSwitching ? "Loading site data…" : activeSite.address}
            </span>
          </div>
          <ChevronDown
            className={cn(
              "size-4 shrink-0 text-muted-foreground transition-transform",
              isOpen && "rotate-180",
            )}
            aria-hidden
          />
        </button>
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Content
          role="listbox"
          aria-label="Choose site"
          align="start"
          sideOffset={8}
          // The sidebar closes the mobile drawer on Escape; Escape here
          // should close only this list.
          onKeyDown={(event) => {
            if (event.key === "Escape") event.stopPropagation();
          }}
          className="z-[60] max-h-80 w-[var(--radix-popover-trigger-width)] overflow-y-auto rounded-xl border border-border bg-card p-1 shadow-lg"
        >
          {sites.map((site) => {
            const isActive = site.id === activeSiteId;
            const isLive = isActive && activeIsLive;
            return (
              <button
                key={site.id}
                type="button"
                role="option"
                aria-selected={isActive}
                onClick={() => handleSelectSite(site.id)}
                className={cn(
                  "flex w-full items-start gap-2 rounded-md px-3 py-2 text-left transition-colors outline-none focus-visible:bg-muted",
                  isActive ? "bg-primary/10" : "hover:bg-muted",
                )}
              >
                <div className="mt-0.5">
                  {isActive ? (
                    <Check className="size-4 text-primary" aria-hidden />
                  ) : (
                    <Circle className="size-4 text-muted-foreground/40" aria-hidden />
                  )}
                </div>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span
                    className={cn(
                      "truncate text-sm font-medium leading-tight",
                      isActive ? "text-foreground" : "text-foreground/90",
                    )}
                  >
                    {site.siteName}
                  </span>
                  <span className="truncate text-sm text-muted-foreground">
                    {site.address}
                  </span>
                </div>
                {isActive && activeSubstate ? (
                  <span
                    className={cn(
                      "shrink-0 rounded-full border px-1.5 py-0.5 text-xs font-semibold",
                      isLive
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                        : "border-amber-500/30 bg-amber-500/10 text-amber-400",
                    )}
                  >
                    {isLive ? "Connected" : "Not live"}
                  </span>
                ) : null}
              </button>
            );
          })}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
