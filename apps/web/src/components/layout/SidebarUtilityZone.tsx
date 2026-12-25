"use client";

/**
 * SidebarUtilityZone — bottom-pinned stack of utility controls in the
 * sidebar (per docs/redesign/09-sidebar-shell.md §6).
 *
 * Order, top to bottom:
 *   1. Connect System CTA (only while no inverter is connected).
 *   2. Integration status pill — links to Settings → Integrations.
 *   3. Plan badge (kept from the previous design, minified).
 *   4. Support link.
 *   5. Sign out (only when a session exists).
 *
 * This zone never scrolls; if the nav list grows, the nav scrolls
 * independently above it.
 */

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { CircuitBoard, LifeBuoy, LogOut, Plug, Sparkles } from "lucide-react";
import { track } from "@/lib/analytics/client";
import { logoutAuth } from "@/lib/api/auth";
import { hasClientSession } from "@/lib/auth/client-session";
import { cn } from "@/lib/utils";
import { isOnboardingSubstate, needsInverter, type OnboardingSubstate } from "@/lib/view-models/onboarding";

function getCookie(name: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  const match = document.cookie.match(new RegExp("(^| )" + name + "=([^;]+)"));
  return match ? decodeURIComponent(match[2]) : undefined;
}

// Cookie + custom event form an external store; `useSyncExternalStore`
// reads it without a cascading setState-in-effect and stays SSR-safe.
function readSubstate(): OnboardingSubstate | null {
  const mirrored = getCookie("sip.substate");
  return isOnboardingSubstate(mirrored) ? mirrored : null;
}

function getServerSubstate(): OnboardingSubstate | null {
  return null;
}

function subscribeToSubstate(onStoreChange: () => void): () => void {
  window.addEventListener("sip:substate-change", onStoreChange);
  return () => window.removeEventListener("sip:substate-change", onStoreChange);
}

function getServerHasSession(): boolean {
  return false;
}

const AUTH_USER_KEY = "sip.authUser";

const INTEGRATION_LABELS: Record<OnboardingSubstate, string> = {
  anonymous: "Not connected yet",
  "no-site": "Not connected yet",
  "never-synced": "No inverter connected",
  "awaiting-reading": "Awaiting first reading",
  "connection-error": "1 integration needs attention",
  "connection-unknown": "View integrations",
  "stale-telemetry": "1 integration needs attention",
  live: "All systems connected",
};

export function SidebarUtilityZone() {
  const substate = useSyncExternalStore(subscribeToSubstate, readSubstate, getServerSubstate);
  const signedIn = useSyncExternalStore(subscribeToSubstate, hasClientSession, getServerHasSession);
  const [signingOut, setSigningOut] = useState(false);
  const router = useRouter();

  async function handleSignOut() {
    setSigningOut(true);
    try {
      // The API revokes every token for this user; the backend proxy clears
      // the HttpOnly session cookies whatever the API answers.
      await logoutAuth();
    } catch {
      // Network failure: still drop local state below.
    }
    try {
      window.localStorage.removeItem(AUTH_USER_KEY);
    } catch {
      // localStorage can throw in private mode; ignore.
    }
    router.push("/auth");
    // Server components cached for the signed-in session must re-render.
    router.refresh();
  }

  // The plan badge is a subscription upsell surface — doc 17 §3.3 requires
  // `subscription_upsell_shown` once per mount for funnel-ratio denominators.
  useEffect(() => {
    track(
      "subscription_upsell_shown",
      { surface: "sidebar_utility" },
      { surface: "sidebar" },
    );
  }, []);

  // Signed in, but no dashboard has told this browser yet: claim nothing.
  const isUnknown = substate === null && signedIn;
  const showConnect = substate ? needsInverter(substate) : !signedIn;
  const integrationLabel = substate
    ? INTEGRATION_LABELS[substate]
    : isUnknown
      ? "View integrations"
      : "Not connected yet";
  const integrationTone =
    substate === "live"
      ? "text-emerald-400"
      : substate === "stale-telemetry" || substate === "connection-error"
        ? "text-amber-400"
        : "text-muted-foreground";

  return (
    <div className="space-y-2 border-t border-slate-800/60 p-3">
      {/* 1. Connect System (conditional) */}
      {showConnect ? (
        <Link
          href="/settings#system-configuration"
          onClick={() =>
            track(
              "sidebar_connect_click",
              { surface: "sidebar_utility" },
              { surface: "sidebar" },
            )
          }
          className="group flex items-center gap-2.5 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-xs font-semibold text-indigo-300 transition-colors hover:bg-indigo-500/20"
        >
          <Plug className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">Connect system</span>
        </Link>
      ) : null}

      {/* 2. Integration status pill */}
      <Link
        href="/settings#integrations"
        className={cn(
          "flex items-center gap-2 rounded-lg border border-border/60 bg-card/60 px-3 py-1.5 text-xs transition-colors hover:bg-muted/60",
          integrationTone,
        )}
        aria-label={`Integration status: ${integrationLabel}`}
      >
        <CircuitBoard className="size-3 shrink-0" aria-hidden />
        <span className="truncate">{integrationLabel}</span>
      </Link>

      {/* 3. Plan badge */}
      <div className="flex items-center gap-2 rounded-lg bg-slate-900/50 px-3 py-2">
        <Sparkles className="size-3.5 shrink-0 text-amber-400" aria-hidden />
        <div className="flex min-w-0 flex-col">
          <span className="text-xs font-semibold leading-tight text-white">Premium</span>
          <span className="truncate text-xs leading-tight text-slate-400">
            View account
          </span>
        </div>
      </div>

      {/* 4. Support link */}
      <Link
        href="/onboarding"
        onClick={() => track("sidebar_support_click", {}, { surface: "sidebar" })}
        className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs text-slate-400 transition-colors hover:bg-slate-900/50 hover:text-slate-200"
      >
        <LifeBuoy className="size-3 shrink-0" aria-hidden />
        <span>Support &amp; docs</span>
      </Link>

      {/* 5. Sign out */}
      {signedIn ? (
        <button
          type="button"
          onClick={handleSignOut}
          disabled={signingOut}
          className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-xs text-slate-400 transition-colors hover:bg-slate-900/50 hover:text-slate-200 disabled:opacity-60"
        >
          <LogOut className="size-3 shrink-0" aria-hidden />
          <span>{signingOut ? "Signing out…" : "Sign out"}</span>
        </button>
      ) : null}
    </div>
  );
}
