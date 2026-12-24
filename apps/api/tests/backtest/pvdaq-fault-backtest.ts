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
 *  - replays the owner's alerts (ADR-0014) over the real year, one open at a
 *    time, and counts how many open and how long they stay. No fault is known,
 *    so nearly all early warnings are false alarms. It uses daily totals, so
 *    the rule about holes in the readings is not covered.
 *
 * Usage (from apps/api):
 *   BACKTEST_CACHE=/tmp/bt-cache NODE_USE_ENV_PROXY=1 npx ts-node tests/backtest/pvdaq-fault-backtest.ts --year 2024 10092 10014 10079
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { summarizeDaylightWeather, weatherAdjustedDayKwh } from "../../src/data-ingestion/period-weather";
import { toPeriodWeatherHours } from "../../src/integrations/providers/adapters/open-meteo-period-weather.provider";
import { toSouthBasedAzimuth } from "../../src/integrations/providers/common/panel-orientation";
import type { PeriodWeatherHour } from "../../src/integrations/providers/contracts/period-weather-provider.interface";
import {
  CLEAR_DAY_MAX_CLOUD_PERCENT,
  detectRecurringFaults,
  type LossDay,
  CALIBRATION_WINDOW_DAYS,
  RECENT_WINDOW_DAYS,
  type RecurringFaultKind
} from "../../src/engine/recurring-fault.engine";
import { assessProduction } from "../../src/engine/production-alert.engine";

const S3 = "https://oedi-data-lake.s3.amazonaws.com/pvdaq/csv";
const LOSS_PERCENT = 14;

interface PvdaqMetadata {
  System: { power: string; timezone_code: string };
  Site: { latitude: string; longitude: string };
  Mount: Record<string, { tilt: string; azimuth: string }>;
}

function asMetadata(value: unknown): PvdaqMetadata {
  const v = value as Partial<PvdaqMetadata> | null;
  if (!v?.System?.power || !v.System.timezone_code || !v.Site?.latitude || !v.Site.longitude || !v.Mount) {
    throw new Error("Unexpected PVDAQ metadata shape.");
  }
  return v as PvdaqMetadata;
}

const DAY_MS = 86_400_000;
const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;

/** Downloads are kept in BACKTEST_CACHE when it is set, so a re-run costs no provider quota. */
async function get(url: string): Promise<string> {
  const dir = process.env.BACKTEST_CACHE;
  const file = dir ? join(dir, createHash("sha256").update(url).digest("hex")) : null;
  if (file && existsSync(file)) return readFileSync(file, "utf8");
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const body = await res.text();
  if (file) writeFileSync(file, body);
  return body;
}

async function lossDays(systemId: string, year: number): Promise<LossDay[]> {
  const meta = asMetadata(JSON.parse(await get(`${S3}/system_metadata/${systemId}_system_metadata.json`)) as unknown);
  const mount = Object.values(meta.Mount)[0];
  const lines = (await get(`${S3}/pvdata/system_id%3D${systemId}/year%3D${year}/${systemId}_ac_${year}0101_${year}1231.csv`))
    .trim()
    .split("\n");
  const energyColumn = lines[0].split(",").findIndex((h) => /energy.*daily_sum/.test(h));
  if (energyColumn < 0) throw new Error(`System ${systemId}: no daily energy column.`);
  const actual = new Map<string, number>();
  for (const line of lines.slice(1)) {
    const cells = line.split(",");
    const kwh = Number(cells[energyColumn]);
    if (cells[energyColumn] !== "" && Number.isFinite(kwh)) actual.set(cells[0], kwh);
  }

  const params = new URLSearchParams({
    latitude: meta.Site.latitude,
    longitude: meta.Site.longitude,
    start_date: `${year}-01-01`,
    end_date: `${year}-12-31`,
    timezone: meta.System.timezone_code,
    hourly: "cloud_cover,temperature_2m,shortwave_radiation,global_tilted_irradiance",
    tilt: String(Number(mount.tilt)),
    azimuth: String(toSouthBasedAzimuth(Number(mount.azimuth)))
  });
  const body: unknown = JSON.parse(await get(`https://archive-api.open-meteo.com/v1/archive?${params}`));
  const hours = toPeriodWeatherHours(body as Parameters<typeof toPeriodWeatherHours>[0]);
  const byDay = new Map<string, PeriodWeatherHour[]>();
  for (const h of hours) byDay.set(h.time.slice(0, 10), [...(byDay.get(h.time.slice(0, 10)) ?? []), h]);

  const days: LossDay[] = [];
  for (const [date, dayHours] of byDay) {
    const weather = summarizeDaylightWeather(dayHours);
    const actualKwh = actual.get(date);
    if (!weather || actualKwh === undefined) continue;
    const baselineKwh = weatherAdjustedDayKwh({
      systemSizeKw: Number(meta.System.power),
      lossPercent: LOSS_PERCENT,
      effectiveIrradiationKwhM2: weather.effectiveIrradiationKwhM2
    });
    if (baselineKwh === null || baselineKwh <= 0) continue;
    days.push({ date, actualKwh, baselineKwh, cloudCoverPercent: weather.cloudCoverPercent });
  }
  return days;
}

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
    const days = await lossDays(systemId, year);
    let evaluated = 0;
    const alarmsByMonth: Record<string, number> = {};
    const alarmsByKind: Record<string, number> = {};
    for (let i = 0; i < days.length; i += 1) {
      const report = detectRecurringFaults(days.slice(0, i + 1));
      if (report.status !== "evaluated") continue;
      evaluated += 1;
      if (report.findings.length) alarmsByMonth[days[i].date.slice(5, 7)] = (alarmsByMonth[days[i].date.slice(5, 7)] ?? 0) + 1;
      for (const f of report.findings) alarmsByKind[f.kind] = (alarmsByKind[f.kind] ?? 0) + 1;
    }
    const opened: Record<string, number> = {};
    let openReference: number | null = null;
    let openDays = 0;
    for (let i = 0; i < days.length; i += 1) {
      const from = dayNumber(days[i].date) - CALIBRATION_WINDOW_DAYS - RECENT_WINDOW_DAYS;
      const history = days.slice(0, i + 1).filter((d) => dayNumber(d.date) >= from);
      const result = assessProduction(history, openReference === null ? {} : { reference: openReference });
      if (result.status === "normal") openReference = null;
      if (result.status === "drop" && openReference === null) {
        openReference = result.referenceLevel;
        opened[result.drop.kind] = (opened[result.drop.kind] ?? 0) + 1;
      }
      if (openReference !== null) openDays += 1;
    }
    const alarmDays = Object.values(alarmsByMonth).reduce((a, b) => a + b, 0);

    const planted: Record<Plant, { cases: number; found: number; delays: number[]; other: number }> = {
      step15: { cases: 0, found: 0, delays: [], other: 0 },
      ramp12: { cases: 0, found: 0, delays: [], other: 0 },
      outages: { cases: 0, found: 0, delays: [], other: 0 }
    };
    const first = dayNumber(days[0].date);
    const last = dayNumber(days[days.length - 1].date);
    for (let startDay = first + 120; startDay + 30 <= last; startDay += 30) {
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
    console.log(`\nPVDAQ ${systemId}, ${year}: ${days.length} days, ${evaluated} evaluated`);
    console.log(`  alarm days on the real data: ${alarmDays} (${((100 * alarmDays) / Math.max(evaluated, 1)).toFixed(1)} %)`, alarmsByKind, "by month:", alarmsByMonth);
    console.log(`  alerts opened on the real data (first kind):`, opened, `open on ${openDays} days`);
    for (const [kind, p] of Object.entries(planted)) {
      console.log(`  planted ${kind}: found ${p.found}/${p.cases}, median delay ${medianDelay(p.delays)} days, other finding only ${p.other}`);
    }
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
