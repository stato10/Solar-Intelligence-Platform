"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Popover } from "radix-ui";
import { ChevronDown, MapPin, Check, Circle, Loader2 } from "lucide-react";
import { fetchUserSites } from "@/lib/api/sites";
import { ApiHttpError } from "@/lib/api/client";
import type { Site } from "@/lib/contracts/onboarding";
import { setActiveSite } from "@/app/actions";
import { cn } from "@/lib/utils";
import { hasClientSession } from "@/lib/auth/client-session";
import { needsSiteReload, resolveActiveSiteId } from "@/lib/sites/active-site";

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
  // Session state the current list was loaded for (null = not loaded yet).
  // The app shell stays mounted through sign-in and sign-out, so the list is
  // reloaded on navigation whenever the session changed.
  const loadedForSession = useRef<boolean | null>(null);

  useEffect(() => {
    onSwitchingChange?.(isSwitching);
  }, [isSwitching, onSwitchingChange]);

  useEffect(() => {
    const hasSession = hasClientSession();
    if (!needsSiteReload(loadedForSession.current, hasSession)) return;
    loadedForSession.current = hasSession;
    let cancelled = false;
    let finished = false;

    async function loadSites() {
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
            router.refresh();
          } catch {
            // Non-fatal: the next navigation will retry.
          }
        }
      } catch (error) {
        // Allow a retry on the next navigation.
        loadedForSession.current = null;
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
      if (!finished && loadedForSession.current === hasSession) loadedForSession.current = null;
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
    // The transition stays pending until the refreshed server components
    // (the new site's data) have rendered, which drives the loading state.
    startSwitch(async () => {
      try {
        await setActiveSite(siteId);
        router.refresh();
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
            <span className="truncate text-[11px] leading-tight text-muted-foreground">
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
                  <span className="truncate text-[11px] text-muted-foreground">
                    {site.address}
                  </span>
                </div>
                {isActive ? (
                  <span
                    className={cn(
                      "shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold",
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
