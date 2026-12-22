/**
 * What the owner should do, by the drop's shape. The same sentences as the
 * alert card (apps/web/src/lib/view-models/production-alert.ts);
 * apps/web/tests/production-alert.mjs fails when they differ.
 */

/** A one-day drop this large looks like downtime, not dirt. */
const LIKELY_OFF_DROP_PERCENT = 50;

export function productionAlertAdvice(alert: {
  kind: "single_day_drop" | "persistent_underperformance" | "gradual_decline" | "repeated_outages";
  dropPercent: number;
}): string {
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
