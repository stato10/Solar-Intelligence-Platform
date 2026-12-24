import { gapMoney, selfUseRatio, type SelfUse } from "../engine/loss.engine";
import type { ProductionAlertKind } from "../engine/production-alert.engine";
import type { IrradianceSource } from "../integrations/providers/contracts/period-weather-provider.interface";

export type ProductionAlertSeverity = "low" | "moderate" | "high";

/** What the owner sees. Codes and numbers only; the web owns the wording. */
export interface ProductionAlertView {
  id: string;
  kind: ProductionAlertKind;
  severity: ProductionAlertSeverity;
  /** YYYY-MM-DD, site-local. */
  since: string;
  lastDate: string;
  evidenceDays: number;
  /** Averages of the evidence days. */
  expectedKwh: number;
  actualKwh: number;
  dropPercent: number;
  lostKwh: number;
  affectedDaysPerMonth: number;
  /** "cams" must be shown with the Copernicus credit (ADR-0013). */
  irradianceSource: IrradianceSource;
  /** Null when the site has no tariff: money is never guessed. */
  money: ({
    currency: string;
    perDay: number;
    perMonth: number;
  } & SelfUse) | null;
}

export interface ProductionMonitoringView {
  siteId: string;
  /**
   * waiting_for_data = connected, but no full day measured yet. learning = too
   * few clear days to know the site's normal level. checking = the last clear
   * day was low and the next one decides.
   */
  status: "not_connected" | "waiting_for_data" | "learning" | "checking" | "active";
  lastMeasuredDate: string | null;
  measuredDays: number;
  alert: ProductionAlertView | null;
}

export interface StoredProductionAlert {
  id: string;
  kind: ProductionAlertKind;
  since: Date;
  lastDate: Date;
  expectedKwh: number;
  actualKwh: number;
  evidenceDays: number;
  affectedDaysPerMonth: number;
  irradianceSource: IrradianceSource;
}

const HIGH_DROP_PERCENT = 30;
const MODERATE_DROP_PERCENT = 10;

const round1 = (value: number) => Math.round(value * 10) / 10;
const round2 = (value: number) => Math.round(value * 100) / 100;

/** A `@db.Date` value (midnight UTC) as its calendar day. */
export const isoDate = (date: Date): string => date.toISOString().slice(0, 10);

export function toProductionAlertView(
  alert: StoredProductionAlert,
  tariff: ({ currency: string; importRate: number; exportRate: number } & SelfUse) | null
): ProductionAlertView {
  // From the rounded values, so the figures on the card add up.
  const expectedKwh = round1(alert.expectedKwh);
  const actualKwh = round1(alert.actualKwh);
  const lostKwh = round1(expectedKwh - actualKwh);
  const dropPercent = expectedKwh > 0 ? round1((lostKwh / expectedKwh) * 100) : 0;
  const perDay = tariff ? round2(gapMoney(lostKwh, selfUseRatio(tariff.selfUsePercent), tariff)) : 0;
  return {
    id: alert.id,
    kind: alert.kind,
    severity:
      alert.kind === "repeated_outages" || dropPercent >= HIGH_DROP_PERCENT
        ? "high"
        : dropPercent >= MODERATE_DROP_PERCENT ? "moderate" : "low",
    since: isoDate(alert.since),
    lastDate: isoDate(alert.lastDate),
    evidenceDays: alert.evidenceDays,
    expectedKwh,
    actualKwh,
    dropPercent,
    lostKwh,
    affectedDaysPerMonth: alert.affectedDaysPerMonth,
    irradianceSource: alert.irradianceSource,
    money: tariff
      ? {
          currency: tariff.currency,
          perDay,
          perMonth: round2(perDay * alert.affectedDaysPerMonth),
          selfUsePercent: tariff.selfUsePercent,
          selfUseSource: tariff.selfUseSource
        }
      : null
  };
}
