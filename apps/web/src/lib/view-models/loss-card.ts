import type { IntelligenceLossBreakdown } from "@/lib/contracts/dashboard";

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
  /** "/ day" for a typical day, "yesterday" style label for a measured day. */
  periodLabel: string;
  /** Long form for the explanation under the amount. */
  periodDescription: string;
  split: LossSplitView | null;
  /** Why there is no split, when the card shows measured data without one. */
  splitUnavailableNote: string | null;
}

/** Below this many kWh an equipment part is noise for one day (ADR-0012: ±10-16 %). */
const EQUIPMENT_NOISE_SHARE = 0.05;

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

export function lossCardView(loss: IntelligenceLossBreakdown): LossCardView {
  const date = shortDate(loss.periodDate);
  const measured = date !== null;
  const periodLabel = measured ? `yesterday, ${date}` : "/ typical day";
  const periodDescription = measured
    ? `Measured production on ${date} against what the system should have made that day.`
    : "One typical day of the benchmark, not a month.";

  const attribution = loss.attribution;
  if (!attribution || !attribution.available) {
    const note = attribution && loss.mode === "real" ? UNAVAILABLE_NOTES[attribution.reason] ?? null : null;
    return { periodLabel, periodDescription, split: null, splitUnavailableNote: note };
  }

  const weatherKwh = attribution.weatherErrorKwh;
  const equipmentKwh = attribution.equipmentCorrectionKwh;
  const bothLosses = weatherKwh > 0 && equipmentKwh > 0;
  const share = (part: number) =>
    bothLosses ? Math.round((part / (weatherKwh + equipmentKwh)) * 100) : null;
  const noise = attribution.weatherAdjustedExpectedKwh * EQUIPMENT_NOISE_SHARE;
  const verdict = equipmentKwh > noise
    ? "equipment_loss"
    : equipmentKwh < -noise ? "above_baseline" : "within_baseline";

  return {
    periodLabel,
    periodDescription,
    splitUnavailableNote: null,
    split: {
      weatherAdjustedExpectedKwh: round1(attribution.weatherAdjustedExpectedKwh),
      actualKwh: round1(attribution.weatherAdjustedExpectedKwh - equipmentKwh),
      weather: { kwh: round1(weatherKwh), money: attribution.weatherErrorIls, sharePercent: share(weatherKwh) },
      equipment: { kwh: round1(equipmentKwh), money: attribution.equipmentCorrectionIls, sharePercent: share(equipmentKwh) },
      verdict,
    },
  };
}
