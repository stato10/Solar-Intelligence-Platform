/**
 * Decides whether a site's measured production dropped abnormally (ADR-0014).
 * Pure and deterministic: "now" is the last day in the input.
 *
 * Expected production is what the system should have made in that day's
 * weather, scaled to the site's own normal level, so a cloudy day is not a
 * drop. Patterns over days come from the recurring-fault detector (ADR-0012);
 * this adds an early warning from one clear day, recovery, and the figures
 * shown to the owner.
 */
import {
  clearDayLevels,
  dayNumber,
  detectRecurringFaults,
  median,
  OUTAGE_THRESHOLD,
  OUTAGE_WINDOW_DAYS,
  PERSISTENT_THRESHOLD,
  RECENT_WINDOW_DAYS,
  usableLossDays,
  type LossDay,
  type RecurringFaultKind
} from "./recurring-fault.engine";

export type ProductionAlertKind = RecurringFaultKind | "single_day_drop";

export interface ProductionDrop {
  kind: ProductionAlertKind;
  /** YYYY-MM-DD, site-local: first and last day of the evidence. */
  since: string;
  lastDate: string;
  /** Averages over the evidence days. */
  expectedKwh: number;
  actualKwh: number;
  evidenceDays: number;
  /** Days a month the loss applies to if nothing changes: 30, or the outage days. */
  affectedDaysPerMonth: number;
}

export type ProductionAssessment =
  /** No recent clear day to judge: an open alert stays as it is. */
  | { status: "unknown" }
  | { status: "normal" }
  | { status: "drop"; drop: ProductionDrop; referenceLevel: number };

/**
 * One clear day must be this far below the site's own normal level. A single
 * day carries 10-16 % noise, less on clear days (ADR-0012).
 */
export const SINGLE_DAY_DROP = 0.15;
/** Without enough history for a normal level, the model itself can be 10 % off. */
export const SINGLE_DAY_DROP_UNCALIBRATED = 0.2;
/** Earlier clear days that give a first, rough normal level before the detector has enough history. */
const MIN_EARLY_LEVEL_DAYS = 3;
/** A clear day older than this says nothing about the system now. */
export const LATEST_CLEAR_DAY_MAX_AGE_DAYS = 7;
/** Smaller average drops are not worth the owner's attention. */
export const MIN_SHOWN_DROP = 0.05;
const DAYS_PER_MONTH = 30;
/** Days that describe the current state of a decline, rather than its start. */
const DECLINE_FIGURE_DAYS = 5;

/**
 * Consecutive latest clear days at this level that mean the fault is over,
 * although the detector's window still holds the bad days. Outages come and
 * go, so they need a longer run; running at all ends them, and a system that
 * came back weaker is then judged by the other patterns.
 */
const RECOVERY: Record<RecurringFaultKind, { days: number; level: number }> = {
  repeated_outages: { days: 5, level: OUTAGE_THRESHOLD },
  persistent_underperformance: { days: 2, level: 0.95 },
  gradual_decline: { days: 2, level: 0.975 }
};

/** The most disruptive finding is the one shown. */
const PRIORITY: RecurringFaultKind[] = ["repeated_outages", "persistent_underperformance", "gradual_decline"];

interface JudgedDay {
  date: string;
  n: number;
  /** Performance against the site's normal level; 1 = normal. */
  level: number;
  expectedKwh: number;
  actualKwh: number;
}

const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
const round3 = (value: number) => Math.round(value * 1000) / 1000;

/** Median of the first clear days, or the model itself (1) when they are too few or mostly outages. */
function earlyLevel(ratios: number[]): number {
  if (ratios.length < MIN_EARLY_LEVEL_DAYS) return 1;
  const level = median(ratios);
  return level >= OUTAGE_THRESHOLD ? round3(level) : 1;
}

function toDrop(kind: ProductionAlertKind, evidence: JudgedDay[], since: string, affectedDaysPerMonth: number): ProductionDrop | null {
  if (evidence.length === 0) return null;
  const expectedKwh = round3(mean(evidence.map((d) => d.expectedKwh)));
  const actualKwh = round3(mean(evidence.map((d) => d.actualKwh)));
  if (expectedKwh <= 0 || 1 - actualKwh / expectedKwh < MIN_SHOWN_DROP) return null;
  return {
    kind,
    since,
    lastDate: evidence[evidence.length - 1].date,
    expectedKwh,
    actualKwh,
    evidenceDays: evidence.length,
    affectedDaysPerMonth
  };
}

function patternDrop(kind: RecurringFaultKind, since: string, days: JudgedDay[], today: number): ProductionDrop | null {
  const { days: healthyRun, level: healthyLevel } = RECOVERY[kind];
  const latest = days.slice(-healthyRun);
  if (latest.length === healthyRun && latest.every((d) => d.level >= healthyLevel)) return null;

  if (kind === "repeated_outages") {
    const outages = days.filter((d) => d.n > today - OUTAGE_WINDOW_DAYS && d.level < OUTAGE_THRESHOLD);
    // Still down: every day is lost until someone fixes it, not just the days so far.
    const stillDown = days.slice(-2).every((d) => d.level < OUTAGE_THRESHOLD);
    return toDrop(kind, outages, since, stillDown ? DAYS_PER_MONTH : outages.length);
  }
  const recent = days.filter((d) => d.n > today - RECENT_WINDOW_DAYS && d.level >= OUTAGE_THRESHOLD);
  if (kind === "gradual_decline") return toDrop(kind, recent.slice(-DECLINE_FIGURE_DAYS), since, DAYS_PER_MONTH);
  // The window may start with healthy days; the drop starts at the first low one.
  const firstLow = recent.findIndex((d) => d.level < PERSISTENT_THRESHOLD);
  const evidence = firstLow < 0 ? [] : recent.slice(firstLow);
  return toDrop(kind, evidence, evidence[0]?.date ?? since, DAYS_PER_MONTH);
}

/**
 * `reference` is the site's normal level stored with an open alert, so a long
 * fault is still judged against how the system worked before it.
 */
export function assessProduction(input: LossDay[], options: { reference?: number } = {}): ProductionAssessment {
  const usable = usableLossDays(input);
  const clear = clearDayLevels(usable);
  if (clear.length === 0) return { status: "unknown" };

  const report = detectRecurringFaults(usable, options);
  const calibrated = report.status === "evaluated";
  const normal = calibrated ? report.calibration : earlyLevel(clear.slice(0, -1).map((d) => d.ratio));
  const byDate = new Map(usable.map((d) => [d.date, d]));
  const days: JudgedDay[] = clear.map(({ date, n, ratio }) => {
    const day = byDate.get(date) as LossDay;
    return { date, n, level: ratio / normal, expectedKwh: day.baselineKwh * normal, actualKwh: day.actualKwh };
  });
  const today = dayNumber(usable[usable.length - 1].date);

  const latest = days[days.length - 1];
  if (latest.n < today - LATEST_CLEAR_DAY_MAX_AGE_DAYS) return { status: "unknown" };

  const findings = report.status === "evaluated" ? report.findings : [];
  for (const kind of PRIORITY) {
    const finding = findings.find((f) => f.kind === kind);
    const drop = finding ? patternDrop(kind, finding.since, days, today) : null;
    if (drop) return { status: "drop", drop, referenceLevel: normal };
  }

  const threshold = calibrated ? SINGLE_DAY_DROP : SINGLE_DAY_DROP_UNCALIBRATED;
  if (latest.level <= 1 - threshold) {
    const drop = toDrop("single_day_drop", [latest], latest.date, DAYS_PER_MONTH);
    if (drop) return { status: "drop", drop, referenceLevel: normal };
  }
  return { status: "normal" };
}
