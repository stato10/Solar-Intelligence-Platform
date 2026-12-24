import type { ProductionAlertView } from "../../performance/production-alert.view";

/** An early warning this large looks like downtime, not dirt. */
const LIKELY_OFF_DROP_PERCENT = 50;

/**
 * Likely cause and what to do. The same sentences as the web's alert card
 * (`apps/web/src/lib/view-models/production-alert.ts`);
 * `apps/web/tests/production-alert.mjs` fails when the two differ.
 */
export function alertAdvice(alert: Pick<ProductionAlertView, "kind" | "dropPercent">): string {
  switch (alert.kind) {
    case "repeated_outages":
      return "The system stopped, or nearly stopped, on several clear days. Check the inverter and its breaker, and call your installer if it happens again.";
    case "persistent_underperformance":
      return "Suspected dirt, new shade or a faulty panel. Check the panels, and call your installer if they are clean and unshaded.";
    case "gradual_decline":
      return "Suspected dirt building up on the panels. Cleaning them is the first thing to try.";
    case "single_day_drop":
      return alert.dropPercent >= LIKELY_OFF_DROP_PERCENT
        ? "The system may have been off for part of the day. Check that the inverter is running."
        : "Suspected dirt or shade on the panels. We recommend checking them.";
  }
}

/** The credit the CAMS licence requires next to figures made from its data (ADR-0013). */
export function alertCredit(alert: Pick<ProductionAlertView, "irradianceSource" | "lastDate">): string | null {
  return alert.irradianceSource === "cams"
    ? `Irradiance: contains modified Copernicus Atmosphere Monitoring Service information ${alert.lastDate.slice(0, 4)}.`
    : null;
}
