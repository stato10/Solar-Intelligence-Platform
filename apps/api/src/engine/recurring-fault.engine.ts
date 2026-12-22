/**
 * Recurring-fault detection on the daily loss split (ADR-0012). Pure and
 * deterministic: "now" is the last day in the input, never the clock.
 *
 * Why not alert on one day: on real systems (NREL PVDAQ, 2024) a single day's
 * equipment part has 10-16 % noise, and the worst days are cloudy ones, where
 * the weather data itself is wrong. So the detector:
 * 1. uses clear days only (radiation-weighted cloud cover below 30 %);
 * 2. calibrates each site: performance = actual / weather-adjusted baseline,
 *    divided by the site's own median performance on earlier clear days
 *    (real systems sit a steady -10 % to +10 % off the model);
 * 3. looks for patterns over days, not single values.
 *
 * A fault that lasts longer than half the calibration window would become the
 * site's "normal". The caller keeps the calibration of the last healthy
 * evaluation and passes it back as `reference` while a finding is open
 * (ADR-0012, X16), so the finding stays until the fault is fixed.
 */

/** One measured day with its weather-adjusted baseline (LossPeriod). */
export interface LossDay {
  /** YYYY-MM-DD, site-local. */
  date: string;
  actualKwh: number;
  baselineKwh: number;
  cloudCoverPercent: number;
}

export type RecurringFaultKind = "persistent_underperformance" | "gradual_decline" | "repeated_outages";

export interface RecurringFault {
  kind: RecurringFaultKind;
  /** First clear day of the evidence. */
  since: string;
  /** Share of production lost, 0-1, against the site's own calibrated level. */
  lossShare: number;
  /** Clear days behind the finding. */
  evidenceDays: number;
}

export type FaultReport =
  | { status: "insufficient_history"; clearDays: number }
  | {
      status: "evaluated";
      /**
       * The site's normal level: median actual/baseline on clear days in the
       * calibration window, the caller's reference, or 1 (the model) when
       * the site produced nothing on most of them.
       */
      calibration: number;
      /** Clear days behind the calibration; 0 when a reference was passed. */
      calibrationDays: number;
      findings: RecurringFault[];
    };

export const CLEAR_DAY_MAX_CLOUD_PERCENT = 30;
/** Days at the end that are judged; calibration uses the days before them. */
export const RECENT_WINDOW_DAYS = 14;
export const CALIBRATION_WINDOW_DAYS = 90;
export const MIN_CALIBRATION_DAYS = 10;
/** Persistent: median calibrated performance of recent clear days below this. */
export const PERSISTENT_THRESHOLD = 0.9;
export const MIN_PERSISTENT_DAYS = 4;
/** Outage day: a clear day below half the site's normal level. */
export const OUTAGE_THRESHOLD = 0.5;
export const OUTAGE_WINDOW_DAYS = 30;
export const MIN_OUTAGE_DAYS = 2;
/** Decline: robust slope over the last 30 days, at least 5 % lost over the window. */
export const DECLINE_WINDOW_DAYS = 30;
export const MIN_DECLINE_DAYS = 8;
export const MIN_DECLINE_SHARE = 0.05;

const DAY_MS = 86_400_000;
export const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Theil-Sen slope: median of pairwise slopes, robust to the odd bad day. */
function theilSenSlope(points: Array<{ x: number; y: number }>): number {
  const slopes: number[] = [];
  for (let i = 0; i < points.length; i += 1) {
    for (let j = i + 1; j < points.length; j += 1) {
      if (points[j].x !== points[i].x) slopes.push((points[j].y - points[i].y) / (points[j].x - points[i].x));
    }
  }
  return slopes.length ? median(slopes) : 0;
}

const isUsable = (d: LossDay) =>
  /^\d{4}-\d{2}-\d{2}$/.test(d.date) &&
  Number.isFinite(dayNumber(d.date)) &&
  new Date(`${d.date}T00:00:00Z`).toISOString().startsWith(d.date) &&
  Number.isFinite(d.actualKwh) && d.actualKwh >= 0 &&
  Number.isFinite(d.baselineKwh) && d.baselineKwh > 0 &&
  Number.isFinite(d.cloudCoverPercent);

/** Valid days, oldest first, one per date (the last one wins, so a re-sent day cannot count twice). */
export function usableLossDays(input: LossDay[]): LossDay[] {
  const byDate = new Map<string, LossDay>();
  for (const d of input) if (isUsable(d)) byDate.set(d.date, d);
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export interface ClearDayLevel {
  date: string;
  /** Days since the epoch, for window arithmetic. */
  n: number;
  /** Actual / weather-adjusted baseline, before calibration. */
  ratio: number;
}

/** The days clear enough to judge the equipment on (see the header). */
export function clearDayLevels(days: LossDay[]): ClearDayLevel[] {
  return days
    .filter((d) => d.cloudCoverPercent < CLEAR_DAY_MAX_CLOUD_PERCENT)
    .map((d) => ({ date: d.date, n: dayNumber(d.date), ratio: d.actualKwh / d.baselineKwh }));
}

/**
 * True when the points are better described by one jump between two levels
 * than by a straight line: a step (failed string, new shading), not a ramp.
 */
function looksLikeStep(points: Array<{ x: number; y: number }>, slope: number): boolean {
  const intercept = median(points.map((p) => p.y - slope * p.x));
  const lineError = points.reduce((sum, p) => sum + Math.abs(p.y - (intercept + slope * p.x)), 0);
  let stepError = Number.POSITIVE_INFINITY;
  for (let k = 3; k <= points.length - 3; k += 1) {
    const before = points.slice(0, k);
    const after = points.slice(k);
    const mb = median(before.map((p) => p.y));
    const ma = median(after.map((p) => p.y));
    const error = before.reduce((s, p) => s + Math.abs(p.y - mb), 0) + after.reduce((s, p) => s + Math.abs(p.y - ma), 0);
    stepError = Math.min(stepError, error);
  }
  return stepError < STEP_ERROR_RATIO * lineError;
}

/** A step must fit clearly better than the line to be called one. */
export const STEP_ERROR_RATIO = 0.8;

export interface FaultDetectorOptions {
  /**
   * The site's normal level from an earlier healthy evaluation. While a
   * finding is open the caller passes it back, so a long fault is not
   * absorbed into the calibration.
   */
  reference?: number;
}

export function detectRecurringFaults(input: LossDay[], options: FaultDetectorOptions = {}): FaultReport {
  const days = usableLossDays(input);
  if (days.length === 0) return { status: "insufficient_history", clearDays: 0 };
  const clear = clearDayLevels(days);
  if (clear.length === 0) return { status: "insufficient_history", clearDays: 0 };
  const reference = options.reference;
  const hasReference = typeof reference === "number" && Number.isFinite(reference) && reference > 0;

  const today = dayNumber(days[days.length - 1].date);
  const recentStart = today - RECENT_WINDOW_DAYS + 1;
  // Outage days would drag the site's normal level down; leave them out of it.
  const calibrationPool = clear.filter((d) => d.n < recentStart && d.n >= recentStart - CALIBRATION_WINDOW_DAYS);
  const rough = calibrationPool.length ? median(calibrationPool.map((d) => d.ratio)) : 0;
  const calibrationDays = calibrationPool.filter((d) => d.ratio >= rough * OUTAGE_THRESHOLD);
  if (!hasReference && calibrationDays.length < MIN_CALIBRATION_DAYS) {
    return { status: "insufficient_history", clearDays: calibrationDays.length };
  }
  // A site that produced (almost) nothing on most clear days has no normal
  // level of its own; judge it against the model (1.0) so it shows as outages.
  const own = calibrationDays.length ? median(calibrationDays.map((d) => d.ratio)) : 0;
  const calibration = hasReference ? (reference as number) : own > 0 ? own : 1;
  const normalized = clear.map((d) => ({ ...d, level: d.ratio / calibration }));
  const findings: RecurringFault[] = [];

  const outages = normalized.filter((d) => d.n > today - OUTAGE_WINDOW_DAYS && d.level < OUTAGE_THRESHOLD);
  if (outages.length >= MIN_OUTAGE_DAYS) {
    findings.push({
      kind: "repeated_outages",
      since: outages[0].date,
      lossShare: round3(1 - median(outages.map((d) => d.level))),
      evidenceDays: outages.length
    });
  }

  // Outage days have their own finding; the level of the rest is the question here.
  const recent = normalized.filter((d) => d.n >= recentStart && d.level >= OUTAGE_THRESHOLD);
  const recentLevel = recent.length ? median(recent.map((d) => d.level)) : 1;
  if (recent.length >= MIN_PERSISTENT_DAYS && recentLevel < PERSISTENT_THRESHOLD) {
    findings.push({
      kind: "persistent_underperformance",
      since: recent[0].date,
      lossShare: round3(1 - recentLevel),
      evidenceDays: recent.length
    });
  }

  const window = normalized.filter((d) => d.n > today - DECLINE_WINDOW_DAYS && d.level >= OUTAGE_THRESHOLD);
  if (window.length >= MIN_DECLINE_DAYS) {
    const points = window.map((d) => ({ x: d.n, y: d.level }));
    const slope = theilSenSlope(points);
    const lost = -slope * (window[window.length - 1].n - window[0].n);
    // A downward slope while the level is still at the site's normal is
    // seasonal drift of the model, not soiling; the site must also be below normal now.
    // A step (failed string) is persistent_underperformance, not soiling.
    if (slope < 0 && lost >= MIN_DECLINE_SHARE && recentLevel < 1 - MIN_DECLINE_SHARE / 2 && !looksLikeStep(points, slope)) {
      findings.push({ kind: "gradual_decline", since: window[0].date, lossShare: round3(lost), evidenceDays: window.length });
    }
  }

  return {
    status: "evaluated",
    calibration: round3(calibration),
    calibrationDays: hasReference ? 0 : calibrationDays.length,
    findings
  };
}

const round3 = (value: number) => Math.round(value * 1000) / 1000;
