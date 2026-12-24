/**
 * Decides whether a site's measured production dropped abnormally (ADR-0014).
 * Pure and deterministic: "now" is the last day in the input.
 *
 * Expected production is what the system should have made in that day's
 * weather, scaled to the site's own normal level, so a cloudy day is not a
 * drop. Patterns over days come from the recurring-fault detector (ADR-0012);
 * this adds an early warning from two clear days, recovery, and the figures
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

/** `single_day_drop` is the early warning; it kept its first name but needs EARLY_DROP_CLEAR_DAYS. */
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
  /** Too few clear days to know this site's normal level. */
  | { status: "learning" }
  /** The latest clear day was low; the next one decides. It neither opens an alert nor ends one. */
  | { status: "checking" }
  | { status: "normal" }
  /** `referenceLevel` is NO_REFERENCE when the site has no normal level yet. */
  | { status: "drop"; drop: ProductionDrop; referenceLevel: number };

/** The latest clear days must each be this far below the site's own normal level. */
export const EARLY_DROP = 0.15;
/**
 * One low clear day is usually haze or morning fog that the weather data
 * missed, whatever its size: on 40 real systems it opened 4 to 5 false alerts
 * a year each. A second one in a row leaves less than one (ADR-0014).
 */
export const EARLY_DROP_CLEAR_DAYS = 2;
/** The limit while the normal level is only a rough one, from the first clear days. */
export const EARLY_DROP_UNCALIBRATED = 0.2;
/** Earlier clear days that give a first, rough normal level before the detector has enough history. */
const MIN_EARLY_LEVEL_DAYS = 3;
/** A clear day older than this says nothing about the system now. */
export const LATEST_CLEAR_DAY_MAX_AGE_DAYS = 7;
/** Smaller average drops are not worth the owner's attention. */
export const MIN_SHOWN_DROP = 0.05;
const DAYS_PER_MONTH = 30;
/** Below this share of the model a system is off; no wrong system size explains it. */
const NO_PRODUCTION = 0.02;
/** Stored with an alert that was judged without a normal level; the detector ignores it. */
export const NO_REFERENCE = 0;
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

/**
 * Median of the first clear days. Null when they are too few, or so low that
 * the entered system size may be wrong: the model alone is not this site's
 * normal, and a wrong one would stay with the alert it opened.
 */
function earlyLevel(ratios: number[]): number | null {
  if (ratios.length < MIN_EARLY_LEVEL_DAYS) return null;
  const level = median(ratios);
  return level >= OUTAGE_THRESHOLD ? round3(level) : null;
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
 * Before a site has a normal level, only a system that is off can be told apart
 * from a wrong system size: two clear days with no production, and none since.
 */
function assessNewSite(usable: LossDay[], clear: { date: string; n: number }[], alertOpen: boolean): ProductionAssessment {
  const isOff = (d: LossDay) => d.actualKwh / d.baselineKwh < NO_PRODUCTION;
  const today = usable[usable.length - 1];
  if (!isOff(today)) return { status: "learning" };
  const recent = clear.filter((d) => d.n > dayNumber(today.date) - RECENT_WINDOW_DAYS).slice(-EARLY_DROP_CLEAR_DAYS);
  const offSince = usable.filter((d) => recent.length > 0 && d.date >= recent[0].date);
  if (recent.length < EARLY_DROP_CLEAR_DAYS || !offSince.every(isOff)) return { status: alertOpen ? "unknown" : "learning" };
  const clearDates = new Set(recent.map((d) => d.date));
  const evidence = offSince
    .filter((d) => clearDates.has(d.date))
    .map((d) => ({ date: d.date, n: dayNumber(d.date), level: 0, expectedKwh: d.baselineKwh, actualKwh: d.actualKwh }));
  const drop = toDrop("single_day_drop", evidence, recent[0].date, DAYS_PER_MONTH);
  return drop ? { status: "drop", drop, referenceLevel: NO_REFERENCE } : { status: "learning" };
}

/**
 * `reference` is the site's normal level stored with an open alert, so a long
 * fault is still judged against how the system worked before it.
 */
export function assessProduction(input: LossDay[], options: { reference?: number } = {}): ProductionAssessment {
  const usable = usableLossDays(input);
  const clear = clearDayLevels(usable);
  if (clear.length === 0) return { status: options.reference === undefined ? "learning" : "unknown" };

  const report = detectRecurringFaults(usable, options);
  const calibrated = report.status === "evaluated";
  const normal = calibrated ? report.calibration : earlyLevel(clear.slice(0, -EARLY_DROP_CLEAR_DAYS).map((d) => d.ratio));
  if (normal === null) return assessNewSite(usable, clear, options.reference !== undefined);
  const byDate = new Map(usable.map((d) => [d.date, d]));
  const days: JudgedDay[] = clear.map(({ date, n, ratio }) => {
    const day = byDate.get(date) as LossDay;
    return { date, n, level: ratio / normal, expectedKwh: day.baselineKwh * normal, actualKwh: day.actualKwh };
  });
  const today = dayNumber(usable[usable.length - 1].date);

  const latest = days[days.length - 1];
  const threshold = calibrated ? EARLY_DROP : EARLY_DROP_UNCALIBRATED;
  const latestIsLow = latest.level <= 1 - threshold;
  if (latest.n < today - LATEST_CLEAR_DAY_MAX_AGE_DAYS) return { status: latestIsLow ? "checking" : "unknown" };

  const findings = report.status === "evaluated" ? report.findings : [];
  for (const kind of PRIORITY) {
    const finding = findings.find((f) => f.kind === kind);
    const drop = finding ? patternDrop(kind, finding.since, days, today) : null;
    if (drop) return { status: "drop", drop, referenceLevel: normal };
  }

  const evidence = days.filter((d) => d.n > today - RECENT_WINDOW_DAYS).slice(-EARLY_DROP_CLEAR_DAYS);
  if (evidence.length === EARLY_DROP_CLEAR_DAYS && evidence.every((d) => d.level <= 1 - threshold)) {
    const drop = toDrop("single_day_drop", evidence, evidence[0].date, DAYS_PER_MONTH);
    if (drop) return { status: "drop", drop, referenceLevel: normal };
  }
  return { status: latestIsLow ? "checking" : "normal" };
}
