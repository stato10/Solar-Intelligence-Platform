import type { DashboardIntelligence, IntelligenceLossBreakdown } from "@/lib/contracts/dashboard";

/**
 * View-model for the loss card (TECH_DEBT X11, X23). Pure: no formatting of
 * money (the card formats in the user's currency) and no clock.
 */

export interface LossSplitPart {
  kwh: number;
  money: number;
  /** Share of the day's gap, 0-100, only when both parts lose energy. */
  sharePercent: number | null;
}

export interface LossSplitView {
  weatherAdjustedExpectedKwh: number;
  actualKwh: number;
  weather: LossSplitPart;
  equipment: LossSplitPart;
  /** One-line reading of the equipment part for the owner. */
  verdict: "equipment_loss" | "within_baseline" | "above_baseline";
}

export interface LossCardView {
  /** "/ typical day", "/ day" (measured, no date) or "on <date>" for a measured day. */
  periodLabel: string;
  /** Long form for the explanation under the amount. */
  periodDescription: string;
  split: LossSplitView | null;
  /** Why there is no split, when the card shows measured data without one. */
  splitUnavailableNote: string | null;
  /** Data credit the licence requires (CAMS is CC-BY, ADR-0013), or null. */
  irradianceCredit: string | null;
}

/**
 * Share of the weather-adjusted baseline below which one day's equipment part
 * is noise, not a finding: the PVDAQ backtest put a single day's error at
 * ±10-16 % (ADR-0012), so only a larger shortfall is called an equipment loss.
 */
const EQUIPMENT_NOISE_SHARE = 0.12;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "15 Dec" from "2026-12-15"; null for anything that is not a calendar date. */
export function shortDate(isoDate: string | undefined): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate ?? "");
  if (!match) return null;
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${day} ${MONTHS[month - 1]}`;
}

const UNAVAILABLE_NOTES: Record<string, string> = {
  no_telemetry: "Connect your inverter to split the gap into weather and equipment.",
  weather_defaulted: "No observed weather for that day, so the gap is not split yet.",
  weather_not_period_matched: "Weather for the same day is not available yet, so the gap is not split.",
  weather_unknown: "No irradiance for that day, so the gap is not split yet.",
};

const round1 = (value: number) => Math.round(value * 10) / 10;

/** Copernicus' required wording for modified CAMS data, with the data year. */
export function irradianceCredit(loss: Pick<IntelligenceLossBreakdown, "irradianceSource" | "periodDate">): string | null {
  if (loss.irradianceSource !== "cams") return null;
  const year = /^(\d{4})-\d{2}-\d{2}$/.exec(loss.periodDate ?? "")?.[1];
  return `Irradiance: contains modified Copernicus Atmosphere Monitoring Service information${year ? ` ${year}` : ""}.`;
}

export function lossCardView(loss: IntelligenceLossBreakdown): LossCardView {
  // The date, not "yesterday": a cached snapshot can be served days later.
  const date = shortDate(loss.periodDate);
  const periodLabel = date ? `on ${date}` : loss.mode === "real" ? "/ day" : "/ typical day";
  const periodDescription = date
    ? `Measured production on ${date} against what the system should have made that day.`
    : loss.mode === "real"
      ? "One day of measured production, not a month."
      : "One typical day of the benchmark, not a month.";

  const attribution = loss.attribution;
  if (!attribution || !attribution.available) {
    const note = attribution && loss.mode === "real" ? UNAVAILABLE_NOTES[attribution.reason] ?? null : null;
    return { periodLabel, periodDescription, split: null, splitUnavailableNote: note, irradianceCredit: irradianceCredit(loss) };
  }

  const weatherKwh = attribution.weatherErrorKwh;
  const equipmentKwh = attribution.equipmentCorrectionKwh;
  const bothLosses = weatherKwh > 0 && equipmentKwh > 0;
  // Shares add up to exactly 100.
  const weatherShare = bothLosses ? Math.round((weatherKwh / (weatherKwh + equipmentKwh)) * 100) : null;
  const equipmentShare = weatherShare === null ? null : 100 - weatherShare;
  const noise = attribution.weatherAdjustedExpectedKwh * EQUIPMENT_NOISE_SHARE;
  const verdict = equipmentKwh > noise
    ? "equipment_loss"
    : equipmentKwh < -noise ? "above_baseline" : "within_baseline";

  return {
    periodLabel,
    periodDescription,
    splitUnavailableNote: null,
    irradianceCredit: irradianceCredit(loss),
    split: {
      weatherAdjustedExpectedKwh: round1(attribution.weatherAdjustedExpectedKwh),
      actualKwh: round1(attribution.weatherAdjustedExpectedKwh - equipmentKwh),
      weather: { kwh: round1(weatherKwh), money: attribution.weatherErrorIls, sharePercent: weatherShare },
      equipment: { kwh: round1(equipmentKwh), money: attribution.equipmentCorrectionIls, sharePercent: equipmentShare },
      verdict,
    },
  };
}

/** What the inverter really made on the last measured day, or null without one. */
export interface MeasuredDayView {
  /** "15 Dec". */
  date: string;
  actualKwh: number;
  /** What the system should have made in that day's weather. */
  expectedKwh: number;
  /** The loss card's own reading, so both cards say the same about the day. */
  verdict: LossSplitView["verdict"];
}

export function measuredDay(loss: DashboardIntelligence["lossBreakdown"]): MeasuredDayView | null {
  if (!loss || "error" in loss || loss.mode !== "real") return null;
  const date = shortDate(loss.periodDate);
  const split = lossCardView(loss).split;
  return date && split ? { date, actualKwh: split.actualKwh, expectedKwh: split.weatherAdjustedExpectedKwh, verdict: split.verdict } : null;
}
