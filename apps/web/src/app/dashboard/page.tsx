import type { AiInsightContractOutputV3, DashboardAggregateData } from "@/lib/contracts";
import { fetchAiInsightsV3, type AiInsightsV3Context } from "@/lib/api/ai-insights";
import { ApiHttpError } from "@/lib/api/client";
import { SiteWithoutSystemError } from "@/lib/api/dashboard";
import { SiteWithoutSystemState } from "@/components/layout/SiteWithoutSystemState";
import { getSessionCookies, getSessionDashboard, getSessionTariff } from "@/lib/api/session-data";
import { fetchDeviceProfileBySite } from "@/lib/api/settings-persist";
import { fetchMarketplaceOpportunities } from "@/lib/api/marketplace";
import type { MarketplaceOpportunity } from "@/lib/contracts/marketplace";
import { toDashboardPageViewModel, usableLossBreakdown } from "@/lib/view-models/dashboard";
import { cleaningRecoverableMonthly } from "@/lib/view-models/cleaning-value";
import { productionAlertView } from "@/lib/view-models/production-alert";
import { deriveNavBadgeCounts } from "@/lib/view-models/nav-badges";
import { partitionDecisionsByPriority } from "@/lib/view-models/energy-decisions";
import {
  deriveOnboardingSubstate,
  shouldReplaceHero,
  shouldRenderStaleRibbon,
  shouldTagAsEstimated,
  type OnboardingSubstate,
} from "@/lib/view-models/onboarding";
import { isDemoMode } from "@/lib/demo/demo-mode";
import { cardGridColumns } from "@/lib/layout/card-grid";
import { DashboardEmptyState, DashboardErrorState } from "./_components/dashboard-state";
import { DashboardCockpit } from "./_components/dashboard-cockpit";

// Primary column
import { HeroInsightCard } from "@/components/dashboard/HeroInsightCard";
import { ZeroDataHero } from "@/components/dashboard/ZeroDataHero";
import { StaleTelemetryBanner } from "@/components/dashboard/StaleTelemetryBanner";
import { LiveDataStatusBadge } from "@/components/dashboard/LiveDataStatusBadge";
import { SubstateBridge } from "@/components/dashboard/SubstateBridge";
import { NavBadgesBridge } from "@/components/layout/NavBadgesBridge";
import { EstimatedSurface } from "@/components/dashboard/EstimatedBadge";
import { ActionLane } from "@/components/dashboard/ActionLane";
import { ProductionAlertCard } from "@/components/dashboard/ProductionAlertCard";
import { moneyBasisNote } from "@/lib/view-models/self-use";
import { LossIntelligenceCard } from "@/components/dashboard/LossIntelligenceCard";
import { EnergyDecisionInsightCard } from "@/components/dashboard/EnergyDecisionInsightCard";
import { MaintenancePanel } from "@/components/dashboard/MaintenancePanel";
import { SavingsPanel } from "@/components/dashboard/SavingsPanel";
import { AiDeepDiveAccordion } from "@/components/dashboard/AiDeepDiveAccordion";

// Right panel
import { UsageWindowCard } from "@/components/dashboard/UsageWindowCard";

import { OnboardingDialog } from "@/components/dashboard/OnboardingDialog";
import { UpgradeStudioCta } from "@/components/dashboard/UpgradeStudioCta";
import { HardwareConnectCta } from "@/components/dashboard/HardwareConnectCta";

interface DashboardPageProps {
  // Next.js 15+: `searchParams` is a Promise (async dynamic params).
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}

export default async function DashboardPage({ searchParams }: DashboardPageProps) {
  let dashboard: DashboardAggregateData | null = null;
  let dashboardVm: ReturnType<typeof toDashboardPageViewModel> | null = null;
  let errorMessage: string | null = null;
  let aiInsights: AiInsightContractOutputV3 | null = null;
  let aiInsightsError: string | null = null;
  let opportunities: MarketplaceOpportunity[] = [];
  let accessToken: string | undefined;
  let activeSiteId: string | undefined;
  // --- Progressive-disclosure onboarding substate ---------------------------
  // Spec: docs/redesign/12-empty-states.md §3 (see also
  // lib/view-models/onboarding.ts for the full rules).
  //
  //   anonymous       — no auth
  //   no-site         — auth but no site selected
  //   never-synced    — site exists but engine mode is "forecast"
  //   stale-telemetry — site was live but last reading > 24h old
  //   live            — fresh real telemetry
  //
  // QA overrides (non-prod only):
  //   ?nodata=1                   → force "never-synced"
  //   ?substate=<any substate>    → force a specific substate
  let substate: OnboardingSubstate = "live";
  let siteWithoutSystem = false;

  try {
    const session = await getSessionCookies();
    accessToken = session.accessToken;
    activeSiteId = session.activeSiteId;

    const params = (await searchParams) ?? {};
    const nodataParam = params["nodata"];
    const nodataForced =
      nodataParam === "1" ||
      nodataParam === "true" ||
      (Array.isArray(nodataParam) && nodataParam.includes("1"));
    const substateParam = params["substate"];
    const forcedSubstate =
      typeof substateParam === "string"
        ? substateParam
        : Array.isArray(substateParam)
          ? substateParam[0]
          : undefined;

    // Request-scoped: shares work with any other page render in this tick.
    dashboard = await getSessionDashboard();

    // Detect the natural substate from signals the data layer gave us.
    const naturalSubstate = deriveOnboardingSubstate({
      isAuthenticated: Boolean(accessToken),
      activeSiteId,
      mode: dashboard?.intelligence?.lossBreakdown?.mode as
        | "real"
        | "estimated"
        | "forecast"
        | undefined,
      lastGeneratedAtIso: dashboard?.generatedAt,
    });

    // Apply QA overrides, preferring the explicit `?substate=...` param.
    if (
      forcedSubstate === "anonymous" ||
      forcedSubstate === "no-site" ||
      forcedSubstate === "never-synced" ||
      forcedSubstate === "stale-telemetry" ||
      forcedSubstate === "live"
    ) {
      substate = forcedSubstate;
    } else if (nodataForced) {
      substate = "never-synced";
    } else {
      substate = naturalSubstate;
    }

    // Tell the shared view-model to route the hero as `no-data` whenever
    // we are in a substate that fully replaces the hero.
    dashboardVm = toDashboardPageViewModel(dashboard, {
      forceNoData: shouldReplaceHero(substate),
    });

    // Profile + tariff in parallel; tariff is request-cached with layout.
    let aiContext: AiInsightsV3Context | undefined;
    if (activeSiteId && accessToken) {
      const [profileResult, tariffResult] = await Promise.allSettled([
        fetchDeviceProfileBySite(activeSiteId, accessToken),
        getSessionTariff(),
      ]);
      aiContext = {
        deviceProfile: profileResult.status === "fulfilled" ? profileResult.value : null,
        tariff: tariffResult.status === "fulfilled" ? tariffResult.value : null,
      };
    }

    // AI first (needs aggregate + context); marketplace depends on AI when
    // available but must not block the page if it fails.
    try {
      aiInsights = await fetchAiInsightsV3(dashboard, accessToken, aiContext);
    } catch (aiError) {
      if (aiError instanceof ApiHttpError && aiError.status === 401) {
        aiInsightsError = "Sign in again to load personalized AI insights.";
      } else {
        aiInsightsError = aiError instanceof Error ? aiError.message : "Unknown AI error";
      }
    }

    try {
      opportunities = await fetchMarketplaceOpportunities(
        dashboard,
        aiInsights ?? undefined,
        accessToken,
      );
    } catch {
      console.warn("Failed to load opportunities dynamically, continuing without them");
    }
  } catch (error) {
    if (error instanceof SiteWithoutSystemError) siteWithoutSystem = true;
    else errorMessage = error instanceof Error ? error.message : "Unknown dashboard error";
  }

  if (siteWithoutSystem) return <SiteWithoutSystemState />;

  const hasError = Boolean(errorMessage);
  const isDashboardEmpty = !hasError && !dashboardVm;

  if (hasError) {
    return (
      <section className="space-y-6">
        <DashboardErrorState message={errorMessage ?? "Unknown dashboard error"} />
        <UpgradeStudioCta />
      </section>
    );
  }

  if (isDashboardEmpty || !dashboardVm) {
    return (
      <section className="space-y-6">
        <DashboardEmptyState />
        <UpgradeStudioCta />
      </section>
    );
  }

  // A failed calculation arrives as { error: true }; treat it like no data.
  const lossBreakdown = usableLossBreakdown(dashboard?.intelligence?.lossBreakdown) ?? undefined;
  const headroomMonthlyIls = dashboard?.intelligence?.profit?.headroomMonthlyIls ?? 0;
  const currentMonthlyIls = dashboard?.intelligence?.profit?.currentMonthlyIls ?? 0;
  // Monthly soiling + heat leakage. The loss card's total is one day (a
  // typical or a measured one), so it must not feed a "/mo" figure (X23).
  const maintenanceLeakage = dashboard?.intelligence?.profit?.maintenanceLeakageMonthlyIls ?? 0;
  const cleaningRecoverable = dashboard ? cleaningRecoverableMonthly(dashboard, maintenanceLeakage) : 0;
  const mode = lossBreakdown?.mode ?? "forecast";

  // --- Action lane routing (spec: docs/redesign/02-dashboard.md §8) ----------
  // Decisions are partitioned into Now / Recommended / Explore-later by
  // the view-model layer; see 01-state-contracts.md §2. LossIntelligenceCard
  // only joins the Now lane when the system is actively at risk — on a
  // healthy dashboard it would read as noise (spec 02 §6 "Modify").
  const systemState = dashboardVm.hero.systemState;
  // `replaceHero` covers A/B/C substates — the hero is swapped for
  // `ZeroDataHero`. `isEstimated` also includes the stale case for the
  // right-panel dimming rule below.
  const replaceHero = shouldReplaceHero(substate);
  const renderStaleRibbon = shouldRenderStaleRibbon(substate);
  const isEstimated = shouldTagAsEstimated(substate);
  const isNoData = replaceHero; // legacy alias — kept to minimize churn.
  const showLossInNow = systemState === "critical" || systemState === "warning";
  const decisionsByPriority = partitionDecisionsByPriority(
    aiInsights?.energyDecisions,
  );
  // In any hero-replacing substate, decision lanes are intentionally
  // suppressed: every "action" would be based on forecasted / canned data
  // and would read as noise next to the dominant onboarding CTA. Spec 12 §3.
  const hasNowActions =
    !replaceHero && (showLossInNow || decisionsByPriority.high.length > 0);
  const hasRecommendedActions =
    !replaceHero && decisionsByPriority.medium.length > 0;
  const hasExploreActions =
    !replaceHero && decisionsByPriority.low.length > 0;

  // Compact relative-time string for the sidebar chip detail slot.
  const staleDetail = substate === "stale-telemetry"
    ? formatRelativeShort(dashboard?.generatedAt)
    : undefined;

  // ── Sidebar urgency badge counts (doc 09 §5) ─────────────────────────
  // Mirrored to cookies via NavBadgesBridge so every page can read them
  // without re-fetching the aggregate. Counts are best-effort derivations
  // from the same data the dashboard already has in hand.
  const { alertCount, maintenanceCount, hasNewOpportunity } =
    deriveNavBadgeCounts(dashboard);

  const productionAlert = dashboard?.productionMonitoring?.alert;

  const showHardwareCta = replaceHero || renderStaleRibbon || mode !== "real";

  return (
    <div className="relative pb-12">
      {/* The demo explains itself in DemoNotice; the tour still opens from the sidebar. */}
      <OnboardingDialog autoOpen={!isDemoMode()} />
      {/* Mirror the server-computed substate into a client cookie so the
          sidebar status chip shows the accurate state. */}
      <SubstateBridge substate={substate} detail={staleDetail} />
      {/* Mirror nav-badge counts so sidebar urgency badges render on every
          page without an extra fetch. */}
      <NavBadgesBridge
        alertCount={alertCount}
        maintenanceCount={maintenanceCount}
        hasNewOpportunity={hasNewOpportunity}
      />
      {/* `#connect` lands on the connect CTA when it is shown (below). */}
      {showHardwareCta ? null : <div id="connect" className="scroll-mt-24"></div>}

      {/* Layout: a two-column top band (priority stream + numeric cockpit),
           then full-width rows. Every row is a CSS grid that fills its width
           at each breakpoint, so neither column leaves an empty area below
           it (see globals.css `.fill-grid`). */}
      <div className="space-y-6 md:space-y-8">
        {productionAlert ? <ProductionAlertCard alert={productionAlertView(productionAlert)} /> : null}
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_360px] xl:gap-8">
          {/* LEFT — status → hero → connect CTA. The hero grows to the cockpit's height. */}
          <section className="flex min-w-0 flex-col gap-6 md:gap-8" data-layout="stream">
            {/* Live-data transparency: are these numbers backed by real
                provider data at the site's coordinates, or fallbacks? */}
            <LiveDataStatusBadge providers={dashboard?.providers} />
            <UpgradeStudioCta />

            {/* 0. Stale-telemetry ribbon — Layer 2 of progressive disclosure.
                 Non-destructive; the last-known dashboard stays visible below. */}
            {renderStaleRibbon ? (
              <StaleTelemetryBanner lastSeenIso={dashboard?.generatedAt} />
            ) : null}

            {/* 1. Hero — swaps to ZeroDataHero for the hero-replacing substates
                 (anonymous / no-site / never-synced). The stale-telemetry
                 substate keeps the normal hero visible because the data below
                 it is still meaningful (it's the last-known state). */}
            <div className="flex flex-1 flex-col *:flex-1">
              {replaceHero ? (
                <ZeroDataHero substate={substate} />
              ) : (
                <HeroInsightCard
                  hero={dashboardVm.hero}
                  opportunities={opportunities}
                  siteId={dashboardVm.siteId}
                  siteName={dashboardVm.siteName}
                />
              )}
            </div>

            {/* Always present while unconnected; the destination of the
                 zero-data hero, the loss card and the stale ribbon. */}
            {showHardwareCta ? (
              <div id="connect" className="scroll-mt-24">
                <HardwareConnectCta />
              </div>
            ) : null}
          </section>

          <DashboardCockpit
            performance={dashboardVm.performance}
            currentMonthlyIls={currentMonthlyIls}
            cleaningRecoverableMonthlyIls={cleaningRecoverable}
            headroomMonthlyIls={headroomMonthlyIls}
            isEstimated={isEstimated}
            dimmed={replaceHero}
            substate={substate}
          />
        </div>

        {/* 2. Now — high priority actions (only when at risk or when we
             have a high-priority behavioral decision to act on today). */}
        {hasNowActions ? (
          <ActionLane
            priority="high"
            subtitle="Needs attention within 48 hours."
          >
            {showLossInNow ? (
              <LossIntelligenceCard demo={isDemoMode()} lossBreakdown={lossBreakdown} basisNote={moneyBasisNote(dashboard?.tariff)} />
            ) : null}
            {decisionsByPriority.high.map((decision) => (
              <EnergyDecisionInsightCard
                key={decision.id}
                decision={decision}
                priority="high"
                opportunities={opportunities}
                siteId={dashboardVm.siteId}
              />
            ))}
          </ActionLane>
        ) : null}

        {/* 3. Recommended — medium priority (forecasted ROI upgrades). */}
        {hasRecommendedActions ? (
          <ActionLane
            priority="medium"
            subtitle="Worth looking at this week."
          >
            {decisionsByPriority.medium.map((decision) => (
              <EnergyDecisionInsightCard
                key={decision.id}
                decision={decision}
                priority="medium"
                opportunities={opportunities}
                siteId={dashboardVm.siteId}
              />
            ))}
          </ActionLane>
        ) : null}

        {/* 4. Explore later — low-priority / low-confidence suggestions.
             Rendered as a tight `rows` lane so they read as secondary. */}
        {hasExploreActions ? (
          <ActionLane
            priority="low"
            subtitle="Long-payback ideas and low-confidence suggestions."
          >
            {decisionsByPriority.low.map((decision) => (
              <EnergyDecisionInsightCard
                key={decision.id}
                decision={decision}
                priority="low"
                opportunities={opportunities}
                siteId={dashboardVm.siteId}
                compact
              />
            ))}
          </ActionLane>
        ) : null}

        {/* Supporting data — compact financial, maintenance and usage cards
             in one grid. Wrapped in EstimatedSurface while in zero-data so
             numbers read as forecasts, not as committed facts. */}
        <section
          aria-label="Supporting data"
          className={`fill-grid grid grid-cols-1 gap-4 ${cardGridColumns(3)}`}
        >
          <EstimatedSurface active={isEstimated}>
            <MaintenancePanel maintenance={dashboardVm.maintenance} />
          </EstimatedSurface>
          <EstimatedSurface active={isEstimated}>
            <SavingsPanel savings={dashboardVm.savings} basisNote={moneyBasisNote(dashboard?.tariff)} />
          </EstimatedSurface>
          {/* Part of the cockpit before: dimmed in zero-data like it. */}
          <EstimatedSurface active={isEstimated} className={replaceHero ? "opacity-75" : undefined}>
            <UsageWindowCard
              usageWindow={dashboardVm.usageWindow}
              opportunities={opportunities}
              siteId={dashboardVm.siteId}
            />
          </EstimatedSurface>

        </section>

        {/* 6. AI deep-dive — collapsed by default, demoted below the fold.
             Suppressed in zero-data: there is no real telemetry for the
             engine to dive into, so the accordion would only advertise an
             empty panel. */}
        {!isNoData ? (
          <AiDeepDiveAccordion
            data={aiInsights as AiInsightContractOutputV3 | null}
            errorMessage={aiInsightsError}
          />
        ) : null}
      </div>

      {/* Subtle data provenance — demoted so it doesn't compete with the product UI */}
      <p
        className="mt-10 text-center text-sm text-muted-foreground"
        title={`Weather: ${dashboardVm.providers.weather} · Solar: ${dashboardVm.providers.solar} · Engine: ${dashboardVm.providers.engine}`}
      >
        {isDemoMode() ? "Test data" : "Live data"} · {dashboardVm.generatedAt}
      </p>
    </div>
  );
}

/**
 * Compact relative time ("3h ago", "2d ago") for the sidebar chip.
 * Kept here because it's tiny and nothing else needs it.
 */
function formatRelativeShort(iso?: string): string | undefined {
  if (!iso) return undefined;
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return undefined;
  const hours = Math.floor((Date.now() - then) / (60 * 60 * 1000));
  if (hours < 1) return "just now";
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return `${Math.floor(days / 7)}w ago`;
}
