/**
 * How many production alerts open on real systems, and how many of them have
 * a reason (ADR-0014, ADR-0017). Not part of CI: needs network, see
 * pvdaq-data.ts.
 *
 * It replays the owner's alerts day by day over one year, one open at a time,
 * and calls an alert supported when at least one of these holds:
 *  - the site's level fell at least 5 % more than in the same weeks of a year
 *    the rule did not see (the year after the judged one, else two years
 *    before it), so it is not the season;
 *  - the first rain afterwards (5 mm in two days, within 120 days) lifted the
 *    level by at least 5 %, so it was dirt.
 * Both are noisy: `chance` is the share of ordinary days that pass the same
 * test, and an alert rule is only worth something above it.
 *
 * It also plants a 15 % step and a 12 % ramp over 30 days
 * every 60 days, and reports how many are found within 45 days and how fast.
 * Daily totals only, so the rule about holes in the readings is not covered.
 *
 * Usage (from apps/api). --seen is the number of years of history before the
 * judged year the rule may use: 0 = a site in its first year.
 *   BACKTEST_CACHE=/tmp/bt-cache NODE_USE_ENV_PROXY=1 npx ts-node tests/backtest/production-alert-backtest.ts --year 2024 --seen 1 10092 10014
 */
import { assessProduction, type ProductionAlertKind } from "../../src/engine/production-alert.engine";
import {
  CALIBRATION_WINDOW_DAYS,
  clearDayLevels,
  dayNumber,
  median,
  RECENT_WINDOW_DAYS,
  SEASON_HISTORY_DAYS,
  type LossDay
} from "../../src/engine/recurring-fault.engine";
import { dailyRain, lossDaysOfYears } from "./pvdaq-data";

const SUPPORT = 0.05;
const YEAR = 365;
const PLANT_DAYS = 45;

interface OpenedAlert {
  kind: ProductionAlertKind;
  /** The day it opened and the last day it was open, since the epoch. */
  n: number;
  lastDay: number;
}
type Verdict = "supported" | "unsupported" | "no_data";

/** The alerts that open between two days, as SitePerformanceService would open and close them. */
function replay(days: LossDay[], from: number, to: number, historyDays: number): OpenedAlert[] {
  const alerts: OpenedAlert[] = [];
  let open: (OpenedAlert & { reference: number; date: string; currentKind: ProductionAlertKind }) | null = null;
  for (const day of days) {
    const n = dayNumber(day.date);
    if (n < from || n > to) continue;
    const anchor: number = open ? Math.min(open.n, n) : n;
    const history = days.filter((d) => dayNumber(d.date) <= n && dayNumber(d.date) >= anchor - historyDays);
    const result = assessProduction(history, open ? { reference: open.reference, referenceDate: open.date, openKind: open.currentKind } : {});
    if (result.status === "normal" || result.status === "learning") open = null;
    if (result.status === "drop") {
      if (open) open.currentKind = result.drop.kind;
      else {
        open = { kind: result.drop.kind, currentKind: result.drop.kind, n, lastDay: n, reference: result.referenceLevel, date: day.date };
        alerts.push(open);
      }
    }
    if (open) open.lastDay = n;
  }
  return alerts;
}

/** Median level of the clear days in a span, or null with fewer than three. */
function levelReader(days: LossDay[]): (from: number, to: number) => number | null {
  const clear = clearDayLevels(days);
  return (from, to) => {
    const ratios = clear.filter((d) => d.n >= from && d.n <= to).map((d) => d.ratio);
    return ratios.length >= 3 ? median(ratios) : null;
  };
}

function judge(n: number, level: (from: number, to: number) => number | null, rain: Map<number, number>, otherYear: number): Verdict {
  const change = (at: number) => {
    const now = level(at - RECENT_WINDOW_DAYS + 1, at + 7);
    const before = level(at - RECENT_WINDOW_DAYS - CALIBRATION_WINDOW_DAYS, at - RECENT_WINDOW_DAYS);
    return now !== null && before ? now / before : null;
  };
  const here = change(n);
  const there = change(n + otherYear);
  const extraDrop = here !== null && there ? 1 - here / there : null;

  let washed: number | null = null;
  for (let d = n; d < n + 120; d += 1) {
    if ((rain.get(d) ?? 0) + (rain.get(d + 1) ?? 0) < 5) continue;
    const dirty = level(d - 14, d - 1);
    const clean = level(d + 2, d + 15);
    if (dirty && clean !== null) washed = clean / dirty - 1;
    break;
  }
  if (extraDrop === null && washed === null) return "no_data";
  return (extraDrop ?? 0) >= SUPPORT || (washed ?? 0) >= SUPPORT ? "supported" : "unsupported";
}

const PLANTS = {
  "15 % step": () => 0.85,
  "12 % ramp": (age: number) => 1 - (0.12 * Math.min(30, age + 1)) / 30
};

function option(name: string, fallback: number): number {
  const at = process.argv.indexOf(name);
  return at >= 0 ? Number(process.argv[at + 1]) : fallback;
}

const percent = (part: number, whole: number) => (whole ? `${Math.round((100 * part) / whole)} %` : "-");

async function main(): Promise<void> {
  const year = option("--year", 2024);
  const seen = option("--seen", 1);
  const systems = process.argv.slice(2).filter((a, i, all) => !a.startsWith("--") && !all[i - 1]?.startsWith("--"));
  if (systems.length === 0) throw new Error("Pass one or more PVDAQ system ids.");
  const historyDays = seen > 0 ? SEASON_HISTORY_DAYS : CALIBRATION_WINDOW_DAYS + RECENT_WINDOW_DAYS;

  const verdicts = new Map<string, Record<Verdict, number>>();
  const count = (key: string, verdict: Verdict) => {
    const row = verdicts.get(key) ?? { supported: 0, unsupported: 0, no_data: 0 };
    row[verdict] += 1;
    verdicts.set(key, row);
  };
  const delays: Record<string, (number | null)[]> = {};
  let judgedSystems = 0;
  let judgedDays = 0;
  let openDays = 0;

  for (const systemId of systems) {
    const nextYear = await lossDaysOfYears(systemId, [year + 1]);
    const otherYear = nextYear.length > 0 ? YEAR : -2 * YEAR;
    const firstYear = nextYear.length > 0 ? year - 1 : year - 2;
    const days = [...(await lossDaysOfYears(systemId, nextYear.length > 0 ? [year - 1, year] : [year - 2, year - 1, year])), ...nextYear];
    const from = dayNumber(`${year}-01-01`);
    const to = dayNumber(`${year}-12-31`);
    const inYear = days.filter((d) => dayNumber(d.date) >= from && dayNumber(d.date) <= to);
    if (inYear.length < 300) continue;
    judgedSystems += 1;
    judgedDays += inYear.length;
    const rain = new Map([...(await dailyRain(systemId, firstYear, nextYear.length > 0 ? year + 1 : year))].map(([date, mm]) => [dayNumber(date), mm]));
    const level = levelReader(days);

    const alerts = replay(days, from, to, historyDays);
    for (const alert of alerts) {
      openDays += alert.lastDay - alert.n + 1;
      const verdict = judge(alert.n, level, rain, otherYear);
      count(alert.kind, verdict);
      count("all", verdict);
    }
    for (let n = from + 4; n < to; n += 11) count("chance", judge(n, level, rain, otherYear));

    for (let start = from + 15; start + PLANT_DAYS <= to; start += 60) {
      if (alerts.some((a) => a.n <= start + 1 && a.lastDay >= start - 3)) continue;
      for (const [name, factor] of Object.entries(PLANTS)) {
        const faulty = days.map((d) => {
          const age = dayNumber(d.date) - start;
          return age < 0 || age >= PLANT_DAYS ? d : { ...d, actualKwh: d.actualKwh * factor(age) };
        });
        const [first] = replay(faulty, start, start + PLANT_DAYS - 1, historyDays);
        (delays[name] ??= []).push(first ? first.n - start : null);
      }
    }
  }

  console.log(`${judgedSystems} systems, ${year}, ${seen > 0 ? "last year known" : "first year"}; open on ${percent(openDays, judgedDays)} of days`);
  for (const [key, v] of [...verdicts].sort()) {
    const total = v.supported + v.unsupported + v.no_data;
    const perYear = key === "chance" ? "" : `${(total / judgedSystems).toFixed(2)} per site and year, `;
    console.log(`  ${key}: ${perYear}${percent(v.supported, v.supported + v.unsupported)} supported`);
  }
  for (const [name, found] of Object.entries(delays)) {
    const hits = found.filter((d): d is number => d !== null);
    console.log(`  planted ${name}: found ${hits.length}/${found.length}${hits.length ? `, median ${median(hits)} days` : ""}`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
