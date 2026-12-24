import type { ProductionAlert, ProductionMonitoring } from "@/lib/contracts/dashboard";
import { defaultLocaleForCurrency, formatCurrency, formatKwh, formatPercent, toSupportedCurrencyCode } from "@/lib/utils/formatters";
import type { HeroInsightVm } from "./dashboard";
import { irradianceCredit, shortDate } from "./loss-card";
import { selfUseNote } from "./self-use";

/**
 * Wording of the production alert (ADR-0014). The API sends codes and numbers
 * only, so every sentence the owner reads is here, ready to translate.
 */
export interface ProductionAlertViewModel {
  title: string;
  /** Which days the figures describe. */
  period: string;
  tone: "danger" | "warning";
  figures: { label: string; value: string; emphasis?: boolean }[];
  /** Likely cause and what to do; suspected, never stated as fact. */
  advice: string;
  /** How sure we are, when it is only an early warning. */
  caveat: string | null;
  /** Which self-use share the money is based on; null without money. */
  selfUseNote: string | null;
  /** Set when there is no tariff, so no money is shown. */
  tariffNote: string | null;
  /** Data credit the CAMS licence requires, or null. */
  credit: string | null;
}

export interface ProductionMonitoringNote {
  text: string;
  action?: { label: string; href: string };
}

/** An early warning this large looks like downtime, not dirt. */
const LIKELY_OFF_DROP_PERCENT = 50;

function advice(alert: ProductionAlert): string {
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

function moneyText(value: number, rawCurrency: string): string {
  const currency = toSupportedCurrencyCode(rawCurrency);
  return formatCurrency(value, { currency, locale: defaultLocaleForCurrency(currency) });
}

/**
 * The hero's state is modelled. A measured drop overrules it when it would
 * otherwise say that the system is fine, right under the alert.
 */
export function withProductionAlert(hero: HeroInsightVm, alert: ProductionAlert | null | undefined): HeroInsightVm {
  if (!alert || (hero.systemState !== "healthy" && hero.systemState !== "optimization")) return hero;
  return {
    ...hero,
    headline: "Your system needs a check",
    explanation: advice(alert),
    primaryCause: advice(alert),
    moneyImpact: alert.money ? moneyText(alert.money.perMonth, alert.money.currency) : formatKwh(alert.lostKwh),
    moneyPeriod: alert.money ? "a month" : "a day",
    status: "warning",
    statusLabel: "Attention needed",
    systemState: "warning",
  };
}

export function productionAlertView(alert: ProductionAlert): ProductionAlertViewModel {
  const since = shortDate(alert.since) ?? alert.since;
  const oneDay = alert.evidenceDays === 1;
  const lastDay = shortDate(alert.lastDate) ?? alert.lastDate;
  return {
    title: "Unusual drop in production",
    period: oneDay ? `Measured on ${lastDay}` : `Since ${since}, average of ${alert.evidenceDays} clear days`,
    tone: alert.severity === "high" ? "danger" : "warning",
    figures: [
      { label: "Expected in that weather", value: formatKwh(alert.expectedKwh) },
      { label: "Produced", value: formatKwh(alert.actualKwh) },
      { label: "Drop", value: formatPercent(alert.dropPercent), emphasis: true },
      { label: "Energy lost", value: `${formatKwh(alert.lostKwh)} a day` },
      ...(alert.money
        ? [
            { label: "Estimated loss per day", value: moneyText(alert.money.perDay, alert.money.currency) },
            { label: "Possible loss per month", value: moneyText(alert.money.perMonth, alert.money.currency), emphasis: true },
          ]
        : []),
    ],
    advice: advice(alert),
    caveat: alert.kind === "single_day_drop" ? "This is an early warning. It closes by itself after a normal clear day." : null,
    selfUseNote: selfUseNote(alert.money ?? undefined),
    tariffNote: alert.money ? null : "Add your tariff in Settings to see what this costs you.",
    credit: irradianceCredit({ irradianceSource: alert.irradianceSource, periodDate: alert.lastDate }),
  };
}

/** One line on the state of monitoring when there is no alert; null when there is nothing to say. */
export function productionMonitoringNote(monitoring: ProductionMonitoring | undefined): ProductionMonitoringNote | null {
  if (!monitoring || monitoring.alert) return null;
  switch (monitoring.status) {
    case "not_connected":
      return {
        text: "Connect your inverter to be alerted when production drops.",
        action: { label: "Connect inverter", href: "/settings#integrations" },
      };
    case "waiting_for_data":
      return { text: "Inverter connected. Drop alerts start after at least five clear days." };
    case "learning":
      return { text: "Learning what is normal for your system. Drop alerts start after at least five clear days." };
    case "checking":
      return { text: "Your last clear day was lower than usual. We will alert you if the next clear day is low too." };
    case "active":
      return { text: `No unusual drop in production. Last measured day: ${shortDate(monitoring.lastMeasuredDate ?? undefined) ?? "unknown"}.` };
  }
}
