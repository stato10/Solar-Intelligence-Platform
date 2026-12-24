/**
 * Loss split + recurring-fault backtest on real production (ADR-0012). Not part
 * of CI: it needs network access to the NREL PVDAQ data lake
 * (oedi-data-lake.s3.amazonaws.com, public, keyless) and archive-api.open-meteo.com.
 *
 * For each PVDAQ system and year it takes the measured daily AC energy, builds
 * each day's weather-adjusted baseline from Open-Meteo plane irradiance (the
 * same pure functions as the API), then:
 *  - replays the detector day by day over the real year and counts alarm days;
 *  - plants faults into copies of the real data every 30 calendar days (15 %
 *    step drop, 12 % ramp over 30 days, three clear-day outages) and reports
 *    how many are found as the matching finding (step -> persistent, ramp ->
 *    decline or persistent, outages -> repeated outages) and after how many
 *    calendar days. Cases where the detector was already alarming before the
 *    fault are left out.
 *
 * The year before is loaded as history, so the season is known (ADR-0017).
 * Alerts as the owner sees them: production-alert-backtest.ts.
 *
 * Usage (from apps/api):
 *   BACKTEST_CACHE=/tmp/bt-cache NODE_USE_ENV_PROXY=1 npx ts-node tests/backtest/pvdaq-fault-backtest.ts --year 2024 10092 10014 10079
 */
import { CLEAR_DAY_MAX_CLOUD_PERCENT, dayNumber, detectRecurringFaults, type LossDay, type RecurringFaultKind } from "../../src/engine/recurring-fault.engine";
import { lossDaysOfYears } from "./pvdaq-data";

type Plant = "step15" | "ramp12" | "outages";
const EXPECTED: Record<Plant, RecurringFaultKind[]> = {
  step15: ["persistent_underperformance"],
  ramp12: ["gradual_decline", "persistent_underperformance"],
  outages: ["repeated_outages"]
};

/** Copy of the days with a fault planted in the 30 calendar days from `startDay`. */
function plant(days: LossDay[], startDay: number, kind: Plant): LossDay[] {
  let outages = 0;
  let nextOutage = startDay;
  return days.map((d) => {
    const n = dayNumber(d.date);
    if (n < startDay || n >= startDay + 30) return d;
    const copy = { ...d };
    if (kind === "step15") copy.actualKwh *= 0.85;
    if (kind === "ramp12") copy.actualKwh *= 1 - (0.12 * (n - startDay + 1)) / 30;
    if (kind === "outages" && n >= nextOutage && outages < 3 && copy.cloudCoverPercent < CLEAR_DAY_MAX_CLOUD_PERCENT) {
      copy.actualKwh *= 0.1;
      outages += 1;
      nextOutage = n + 4;
    }
    return copy;
  });
}

const findings = (days: LossDay[]): RecurringFaultKind[] => {
  const report = detectRecurringFaults(days);
  return report.status === "evaluated" ? report.findings.map((f) => f.kind) : [];
};

async function main(): Promise<void> {
  const yearIndex = process.argv.indexOf("--year");
  const year = yearIndex >= 0 ? Number(process.argv[yearIndex + 1]) : 2024;
  const systems = process.argv.slice(2).filter((a, i, all) => a !== "--year" && all[i - 1] !== "--year");
  if (systems.length === 0) throw new Error("Pass one or more PVDAQ system ids.");

  for (const systemId of systems) {
    const days = await lossDaysOfYears(systemId, [year - 1, year]);
    const firstJudged = days.findIndex((d) => d.date >= `${year}-01-01`);
    if (firstJudged < 0) throw new Error(`System ${systemId} has no days in ${year}.`);
    let evaluated = 0;
    const alarmsByMonth: Record<string, number> = {};
    const alarmsByKind: Record<string, number> = {};
    for (let i = firstJudged; i < days.length; i += 1) {
      const report = detectRecurringFaults(days.slice(0, i + 1));
      if (report.status !== "evaluated") continue;
      evaluated += 1;
      if (report.findings.length) alarmsByMonth[days[i].date.slice(5, 7)] = (alarmsByMonth[days[i].date.slice(5, 7)] ?? 0) + 1;
      for (const f of report.findings) alarmsByKind[f.kind] = (alarmsByKind[f.kind] ?? 0) + 1;
    }
    const alarmDays = Object.values(alarmsByMonth).reduce((a, b) => a + b, 0);

    const planted: Record<Plant, { cases: number; found: number; delays: number[]; other: number }> = {
      step15: { cases: 0, found: 0, delays: [], other: 0 },
      ramp12: { cases: 0, found: 0, delays: [], other: 0 },
      outages: { cases: 0, found: 0, delays: [], other: 0 }
    };
    const first = dayNumber(days[firstJudged].date);
    const last = dayNumber(days[days.length - 1].date);
    for (let startDay = first + 30; startDay + 30 <= last; startDay += 30) {
      const before = days.filter((d) => dayNumber(d.date) < startDay);
      if (findings(before).length) continue;
      for (const kind of Object.keys(planted) as Plant[]) {
        const faulty = plant(days, startDay, kind);
        planted[kind].cases += 1;
        let matched = false;
        let otherSeen = false;
        for (const d of faulty) {
          const n = dayNumber(d.date);
          if (n < startDay || n >= startDay + 30) continue;
          const found = findings(faulty.filter((x) => dayNumber(x.date) <= n));
          if (found.some((k) => EXPECTED[kind].includes(k))) {
            planted[kind].found += 1;
            planted[kind].delays.push(n - startDay);
            matched = true;
            break;
          }
          if (found.length) otherSeen = true;
        }
        if (!matched && otherSeen) planted[kind].other += 1;
      }
    }
    const medianDelay = (d: number[]) => (d.length ? [...d].sort((a, b) => a - b)[Math.floor(d.length / 2)] : null);
    console.log(`\nPVDAQ ${systemId}, ${year}: ${days.length - firstJudged} days, ${evaluated} evaluated`);
    console.log(`  alarm days on the real data: ${alarmDays} (${((100 * alarmDays) / Math.max(evaluated, 1)).toFixed(1)} %)`, alarmsByKind, "by month:", alarmsByMonth);
    for (const [kind, p] of Object.entries(planted)) {
      console.log(`  planted ${kind}: found ${p.found}/${p.cases}, median delay ${medianDelay(p.delays)} days, other finding only ${p.other}`);
    }
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
