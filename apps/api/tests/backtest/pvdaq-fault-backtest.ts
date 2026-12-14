/**
 * Loss split + recurring-fault backtest on real production (ADR-0012). Not part
 * of CI: it needs network access to the NREL PVDAQ data lake
 * (oedi-data-lake.s3.amazonaws.com, public, keyless) and archive-api.open-meteo.com.
 *
 * For each PVDAQ system and year it takes the measured daily AC energy, builds
 * each day's weather-adjusted baseline from Open-Meteo plane irradiance (the
 * same pure functions as the API), then:
 *  - replays the detector day by day over the real year and counts alarm days;
 *  - plants faults into copies of the real data every 30 days (15 % step drop,
 *    12 % ramp over 30 days, three clear-day outages) and reports how many are
 *    found and after how many days. Planted cases where the detector was
 *    already alarming before the fault are left out.
 *
 * Usage (from apps/api):
 *   NODE_USE_ENV_PROXY=1 npx ts-node tests/backtest/pvdaq-fault-backtest.ts --year 2024 10092 10014 10079
 */
import { summarizeDaylightWeather, weatherAdjustedDayKwh } from "../../src/data-ingestion/period-weather";
import { toPeriodWeatherHours } from "../../src/integrations/providers/adapters/open-meteo-period-weather.provider";
import { toSouthBasedAzimuth } from "../../src/integrations/providers/common/panel-orientation";
import type { PeriodWeatherHour } from "../../src/integrations/providers/contracts/period-weather-provider.interface";
import { CLEAR_DAY_MAX_CLOUD_PERCENT, detectRecurringFaults, type LossDay } from "../../src/engine/recurring-fault.engine";

const S3 = "https://oedi-data-lake.s3.amazonaws.com/pvdaq/csv";
const LOSS_PERCENT = 14;

interface PvdaqMetadata {
  System: { power: string; timezone_code: string };
  Site: { latitude: string; longitude: string };
  Mount: Record<string, { tilt: string; azimuth: string }>;
}

async function get(url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

async function lossDays(systemId: string, year: number): Promise<LossDay[]> {
  const meta = JSON.parse(await get(`${S3}/system_metadata/${systemId}_system_metadata.json`)) as PvdaqMetadata;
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
  const hours = toPeriodWeatherHours(JSON.parse(await get(`https://archive-api.open-meteo.com/v1/archive?${params}`)));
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

function plant(days: LossDay[], start: number, kind: Plant): LossDay[] {
  const copy = days.map((d) => ({ ...d }));
  let outages = 0;
  for (let i = start; i < Math.min(start + 30, copy.length); i += 1) {
    if (kind === "step15") copy[i].actualKwh *= 0.85;
    if (kind === "ramp12") copy[i].actualKwh *= 1 - (0.12 * (i - start + 1)) / 30;
    if (kind === "outages" && (i - start) % 4 === 0 && outages < 3 && copy[i].cloudCoverPercent < CLEAR_DAY_MAX_CLOUD_PERCENT) {
      copy[i].actualKwh *= 0.1;
      outages += 1;
    }
  }
  return copy;
}

const alarming = (days: LossDay[]) => {
  const report = detectRecurringFaults(days);
  return report.status === "evaluated" && report.findings.length > 0 ? report.findings.map((f) => f.kind) : null;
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
    const alarmDays = Object.values(alarmsByMonth).reduce((a, b) => a + b, 0);

    const planted: Record<Plant, { cases: number; found: number; delays: number[] }> = {
      step15: { cases: 0, found: 0, delays: [] },
      ramp12: { cases: 0, found: 0, delays: [] },
      outages: { cases: 0, found: 0, delays: [] }
    };
    for (let start = 120; start + 30 < days.length; start += 30) {
      if (alarming(days.slice(0, start))) continue;
      for (const kind of Object.keys(planted) as Plant[]) {
        const faulty = plant(days, start, kind);
        planted[kind].cases += 1;
        for (let i = start; i < start + 30; i += 1) {
          if (alarming(faulty.slice(0, i + 1))) {
            planted[kind].found += 1;
            planted[kind].delays.push(i - start);
            break;
          }
        }
      }
    }
    const medianDelay = (d: number[]) => (d.length ? [...d].sort((a, b) => a - b)[Math.floor(d.length / 2)] : null);
    console.log(`\nPVDAQ ${systemId}, ${year}: ${days.length} days, ${evaluated} evaluated`);
    console.log(`  alarm days on the real data: ${alarmDays} (${((100 * alarmDays) / Math.max(evaluated, 1)).toFixed(1)} %)`, alarmsByKind, "by month:", alarmsByMonth);
    for (const [kind, p] of Object.entries(planted)) {
      console.log(`  planted ${kind}: found ${p.found}/${p.cases}, median delay ${medianDelay(p.delays)} days`);
    }
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
