/**
 * Onboarding substate view-model.
 *
 * Spec-extension: docs/redesign/12-empty-states.md §3 (Zero-data experience).
 * The original spec treated "no-data" as a single binary state. In practice
 * the product has several distinct stages the UI must distinguish to feel
 * native instead of buggy:
 *
 *   A. anonymous       — no auth, no session (public marketing visit).
 *   B. no-site         — authenticated but hasn't added / selected a site.
 *   C. never-synced    — site exists, but no inverter is connected to it.
 *   C2. awaiting-reading — an inverter is connected, but none of its readings
 *                        has arrived yet.
 *   C3. connection-error — an inverter is connected, but it could not be read
 *                        and has no readings.
 *   C4. connection-unknown — the API could not say whether one is connected.
 *   D. stale-telemetry — site was live, but the last reading is > 24h old
 *                        (connector broke, sync stopped).
 *   E. live            — a connected inverter reported within the last 24h.
 *
 * Each substate deserves a different copy, a different CTA, and a different
 * level of dashboard disruption — the page composes three display layers
 * on top of the substate:
 *
 *   - Layer 1 — always-on sidebar status chip (all states)
 *   - Layer 2 — top ribbon for stale-telemetry (D only; non-destructive)
 *   - Layer 3 — ZeroDataHero + onboarding checklist (A/B/C/C2/C3; replaces the
 *               hero. The estimates below it stay once the site is the owner's)
 *
 * Keep this file pure (no React, no DOM) so it is safe to import from both
 * server components and tests.
 */

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------
export const ONBOARDING_SUBSTATES = [
  "anonymous",
  "no-site",
  "never-synced",
  "awaiting-reading",
  "connection-error",
  "connection-unknown",
  "stale-telemetry",
  "live",
] as const;

export type OnboardingSubstate = (typeof ONBOARDING_SUBSTATES)[number];

export function isOnboardingSubstate(value: string | null | undefined): value is OnboardingSubstate {
  return (ONBOARDING_SUBSTATES as readonly (string | null | undefined)[]).includes(value);
}

/** Input signals the detector needs. All optional on purpose — callers from
 *  server components may not know every signal up front. */
export interface OnboardingSignals {
  /** True when the caller has a signed-in session. */
  isAuthenticated?: boolean;
  /** `sip.activeSiteId` cookie value, or undefined when no site is selected. */
  activeSiteId?: string;
  /**
   * The site the numbers on screen belong to. The preview's numbers replace the
   * site's when the active-site cookie names a site this user cannot open.
   */
  dataSiteId?: string;
  /** The site's inverter: its connection and newest reading. Missing when the API could not tell. */
  telemetry?: { status: string | null; lastReadingAt: string | null };
  /** Now, injected for testability. Defaults to `Date.now()` at call time. */
  nowMs?: number;
}

// ---------------------------------------------------------------------------
// Thresholds — single source of truth for the substate rules.
// ---------------------------------------------------------------------------
/** A system that hasn't reported within this window is treated as stale. Longer than any night. */
export const STALE_TELEMETRY_THRESHOLD_MS = 24 * 60 * 60 * 1000; // 24h

// ---------------------------------------------------------------------------
// Detection — who is looking, then the connection, then its last reading.
// ---------------------------------------------------------------------------
/**
 * Resolve the onboarding substate from the available signals.
 *
 * Precedence is important and intentional:
 *   - Anonymous beats everything (no auth → marketing surface).
 *   - No-site beats sync state (authenticated but zero setup → add-a-site
 *     flow, not a telemetry error).
 *   - Never-synced beats stale (no real reading ever → still a connect
 *     flow, not a reconnect flow).
 *   - Stale beats live (last reading > threshold → degraded, show ribbon).
 *   - Live needs proof: a connected inverter with a recent reading. A successful
 *     calculation, or its timestamp, says nothing about the owner's inverter.
 */
export function deriveOnboardingSubstate(
  signals: OnboardingSignals,
): OnboardingSubstate {
  const { isAuthenticated, activeSiteId, dataSiteId, telemetry } = signals;

  if (!isAuthenticated) return "anonymous";
  if (!activeSiteId || (dataSiteId && dataSiteId !== activeSiteId)) return "no-site";

  if (!telemetry) return "connection-unknown";
  if (!telemetry.status || telemetry.status === "disconnected") return "never-synced";

  const lastReadingAt = telemetry.lastReadingAt ? Date.parse(telemetry.lastReadingAt) : NaN;
  if (Number.isNaN(lastReadingAt)) {
    return telemetry.status === "error" ? "connection-error" : "awaiting-reading";
  }

  const now = signals.nowMs ?? Date.now();
  return now - lastReadingAt > STALE_TELEMETRY_THRESHOLD_MS ? "stale-telemetry" : "live";
}

// ---------------------------------------------------------------------------
// Convenience predicates — keep dashboard logic boring and readable.
// ---------------------------------------------------------------------------
/**
 * Which substates warrant a full hero replacement (Layer 3). Substate D
 * intentionally returns false: stale telemetry uses the ribbon pattern
 * instead so the user's last-known state stays visible.
 */
export function shouldReplaceHero(substate: OnboardingSubstate): boolean {
  return (
    substate === "anonymous" ||
    substate === "no-site" ||
    substate === "never-synced" ||
    substate === "awaiting-reading" ||
    substate === "connection-error"
  );
}

/**
 * Whether the numbers are about the owner's own site. The preview's are not, so
 * advice built on them (losses, decisions, AI) would be noise.
 */
export function hasOwnSite(substate: OnboardingSubstate): boolean {
  return substate !== "anonymous" && substate !== "no-site";
}

/** Whether to ask for an inverter. Not when one is connected, or may be. */
export function needsInverter(substate: OnboardingSubstate): boolean {
  return !hasOwnSite(substate) || substate === "never-synced";
}

/** Whether the page should render the stale-telemetry ribbon (Layer 2). */
export function shouldRenderStaleRibbon(substate: OnboardingSubstate): boolean {
  return substate === "stale-telemetry";
}

/**
 * Whether estimated/forecast chips should be applied to data cards. Only a live
 * site goes without: when readings stop, the numbers are still calculated today.
 */
export function shouldTagAsEstimated(substate: OnboardingSubstate): boolean {
  return substate !== "live";
}

// ---------------------------------------------------------------------------
// Copy library — one place where all substate-specific strings live.
// The component that displays them is intentionally dumb and just reads
// from this table.
// ---------------------------------------------------------------------------
export interface SubstateCopy {
  eyebrow: string;
  headline: string;
  body: string;
  ctaLabel: string;
  /** Which checklist step is currently the *active* one. */
  activeStepIndex: number;
}

export const SUBSTATE_COPY: Record<OnboardingSubstate, SubstateCopy> = {
  anonymous: {
    eyebrow: "Preview mode",
    headline: "See how much your solar could save you.",
    body: "Create a free account to connect your system and unlock real-time monitoring.",
    ctaLabel: "Create free account",
    activeStepIndex: 0,
  },
  "no-site": {
    eyebrow: "Almost there",
    headline: "Add your first system to get started.",
    body: "We'll personalize every number on this dashboard once we know your setup.",
    ctaLabel: "Add your system",
    activeStepIndex: 1,
  },
  "never-synced": {
    eyebrow: "Estimated view",
    headline: "Your inverter isn't connected yet.",
    body: "Connect your inverter to switch from estimated values to real-time monitoring.",
    ctaLabel: "Connect your inverter",
    activeStepIndex: 2,
  },
  "awaiting-reading": {
    eyebrow: "Estimated view",
    headline: "Your inverter is connected. No reading has arrived yet.",
    body: "These values are estimates until the first reading arrives. If it takes more than a day, check the connection.",
    ctaLabel: "Check the connection",
    activeStepIndex: 3,
  },
  "connection-error": {
    eyebrow: "Estimated view",
    headline: "We can't read your inverter.",
    body: "The connection was saved, but reading from it failed. These values are estimates until it works.",
    ctaLabel: "Check the connection",
    activeStepIndex: 2,
  },
  "connection-unknown": {
    eyebrow: "Estimated view",
    headline: "We couldn't check your inverter just now.",
    body: "These values are estimates. Reload the page to try again.",
    ctaLabel: "View integrations",
    activeStepIndex: 2,
  },
  "stale-telemetry": {
    eyebrow: "Live data paused",
    headline: "We haven't heard from your system in a while.",
    body: "The numbers are estimates until readings resume. Reconnect to resume live monitoring.",
    ctaLabel: "Troubleshoot connection",
    activeStepIndex: 3,
  },
  live: {
    eyebrow: "Live",
    headline: "Your system is running.",
    body: "",
    ctaLabel: "",
    activeStepIndex: 3,
  },
};

// ---------------------------------------------------------------------------
// Onboarding steps — the checklist renders this array verbatim.
// ---------------------------------------------------------------------------
export interface OnboardingStep {
  id: "account" | "site" | "connect" | "first-reading";
  label: string;
  sublabel: string;
}

export const ONBOARDING_STEPS: OnboardingStep[] = [
  {
    id: "account",
    label: "Create your account",
    sublabel: "Free, 30 seconds, no card.",
  },
  {
    id: "site",
    label: "Add your system details",
    sublabel: "Panel count, tilt, location.",
  },
  {
    id: "connect",
    label: "Connect your inverter",
    sublabel: "SolarEdge · Enphase · SMA · Fronius.",
  },
  {
    id: "first-reading",
    label: "Wait for first reading",
    sublabel: "Usually ~5 minutes after connect.",
  },
];
