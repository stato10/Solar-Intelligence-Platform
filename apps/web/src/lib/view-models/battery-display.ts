import type { RegulatoryRule } from "@/lib/contracts/batteries";
import type { RoiCaseView, RoiResultView } from "./battery-roi";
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
    effect: rule.inForce ? "In force" : pending ? "Proposal, not in force" : enactedNotYet ? "Enacted, starts later" : bindingReasonText(rule.inForceReason),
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

/**
 * Payback time. Without a payback in the compared period (`horizon`), a
 * battery that earns something pays back later; one that loses money each
 * year (`annualNet` <= 0) never does.
 */
export function formatYears(value: number | null, horizon: number, annualNet: number | null = null): string {
  if (value === null || !Number.isFinite(value)) {
    return annualNet !== null && annualNet <= 0 ? "Does not pay back" : `More than ${horizon} years`;
  }
  return `${value.toFixed(1)} years`;
}

/** The result in plain sentences, shown above the numbers. */
export function roiHeadline(
  view: Pick<RoiResultView, "binding" | "scenario" | "differs">,
  currency: string | null,
  years: number,
): { certain: string; scenario: string | null } {
  const sentence = (c: RoiCaseView, prefix: string) => {
    if (!c.available || c.annualNet === null) return `${prefix}: no result, see below.`;
    if (c.annualNet <= 0) {
      return `${prefix}, the battery costs about ${formatMoney(-c.annualNet, currency)} a year more than it brings in, so it does not pay back.`;
    }
    const perYear = `${prefix}, the battery earns or saves about ${formatMoney(c.annualNet, currency)} a year`;
    if (c.paybackYears !== null && Number.isFinite(c.paybackYears) && c.paybackYears <= years) {
      return `${perYear} and pays for itself in about ${c.paybackYears.toFixed(1)} years.`;
    }
    if (c.horizonNet !== null) return `${perYear}, but it does not pay for itself within ${years} years.`;
    return `${perYear}.`;
  };
  return {
    certain: sentence(view.binding, "With what is certain today"),
    scenario: view.differs ? sentence(view.scenario, "If the pending rules pass") : null,
  };
}
