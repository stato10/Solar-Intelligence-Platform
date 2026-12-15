import type { RegulatoryRule } from "@/lib/contracts/batteries";
import { bindingReasonText } from "./battery-roi";

/** Display helpers for the batteries pages: rule rows, money and years. Pure. */

const JURISDICTIONS: Record<string, string> = { IL: "Israel", PH: "Philippines", EU: "European Union" };
const shortDate = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso.slice(0, 10) : date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
};

export interface RuleRowView {
  jurisdiction: string;
  status: string;
  /** "from 18 Feb 2027" / "until …", or null without dates. */
  effective: string | null;
  reviewed: string;
  effect: string;
  tone: "binding" | "pending" | "inactive";
}

/** One rule in the list. The list is not site-specific, so the country check happens in the ROI result. */
export function ruleRowView(rule: RegulatoryRule): RuleRowView {
  const pending = rule.status === "draft" || rule.status === "consultation" || rule.status === "pending_decision";
  const enactedNotYet = rule.status === "enacted" && rule.inForceReason === "not_yet_effective";
  return {
    jurisdiction: JURISDICTIONS[rule.jurisdiction.toUpperCase()] ?? rule.jurisdiction,
    status: rule.status.replace(/_/g, " "),
    effective: rule.effectiveDate ? `${rule.expiresAt ? "" : "from "}${shortDate(rule.effectiveDate)}${rule.expiresAt ? ` – ${shortDate(rule.expiresAt)}` : ""}` : null,
    reviewed: shortDate(rule.lastReviewedAt),
    effect: rule.inForce ? "In force" : pending ? "Proposal: scenario only" : enactedNotYet ? "Enacted, starts later" : bindingReasonText(rule.inForceReason),
    tone: rule.inForce ? "binding" : pending || enactedNotYet ? "pending" : "inactive",
  };
}

/** Money with the tariff's currency, or a plain number when there is none or it is unknown. */
export function formatMoney(value: number | null, currency: string | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const digits = Math.abs(value) < 100 ? 2 : 0;
  if (currency && /^[A-Z]{3}$/.test(currency)) {
    try {
      return new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: digits, minimumFractionDigits: digits }).format(value);
    } catch {
      // Unknown ISO code: fall through to a plain number.
    }
  }
  return new Intl.NumberFormat("en", { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(value);
}

export function formatYears(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "Not within the period";
  return `${value.toFixed(1)} years`;
}
