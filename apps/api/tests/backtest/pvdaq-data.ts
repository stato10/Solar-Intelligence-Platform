/**
 * Real production for the backtests: daily AC energy of home systems from the
 * NREL PVDAQ data lake (public, keyless) with each day's weather-adjusted
 * baseline from the Open-Meteo archive, through the API's own functions.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { summarizeDaylightWeather, weatherAdjustedDayKwh } from "../../src/data-ingestion/period-weather";
import { toPeriodWeatherHours } from "../../src/integrations/providers/adapters/open-meteo-period-weather.provider";
import { toSouthBasedAzimuth } from "../../src/integrations/providers/common/panel-orientation";
import type { PeriodWeatherHour } from "../../src/integrations/providers/contracts/period-weather-provider.interface";
import type { LossDay } from "../../src/engine/recurring-fault.engine";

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


/** A long run makes hundreds of requests; a dropped connection should not end it. */
async function fetchWithRetry(url: string, attempts = 4): Promise<Response> {
  try {
    return await fetch(url, { signal: AbortSignal.timeout(60_000) });
  } catch (error) {
    if (attempts <= 1) throw error;
    return fetchWithRetry(url, attempts - 1);
  }
}

/** Downloads are kept in BACKTEST_CACHE when it is set, so a re-run costs no provider quota. */
async function get(url: string): Promise<string> {
  const dir = process.env.BACKTEST_CACHE;
  const file = dir ? join(dir, createHash("sha256").update(url).digest("hex")) : null;
  if (file && existsSync(file)) return readFileSync(file, "utf8");
  const res = await fetchWithRetry(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const body = await res.text();
  if (file) writeFileSync(file, body);
  return body;
}

export async function lossDays(systemId: string, year: number): Promise<LossDay[]> {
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

/** The system's days in `years`, oldest first; a year PVDAQ does not have is left out. */
export async function lossDaysOfYears(systemId: string, years: number[]): Promise<LossDay[]> {
  const days: LossDay[] = [];
  for (const year of years) {
    try {
      days.push(...(await lossDays(systemId, year)));
    } catch (error) {
      if (!String(error).includes("HTTP 404")) throw error;
    }
  }
  return days;
}

/** Rain per day (mm) at the system. */
export async function dailyRain(systemId: string, fromYear: number, toYear: number): Promise<Map<string, number>> {
  const { Site } = asMetadata(JSON.parse(await get(`${S3}/system_metadata/${systemId}_system_metadata.json`)) as unknown);
  const place = `latitude=${Number(Site.latitude).toFixed(1)}&longitude=${Number(Site.longitude).toFixed(1)}`;
  const url = `https://archive-api.open-meteo.com/v1/archive?${place}&start_date=${fromYear}-01-01&end_date=${toYear}-12-31&daily=precipitation_sum&timezone=GMT`;
  const { daily } = JSON.parse(await get(url)) as { daily: { time: string[]; precipitation_sum: (number | null)[] } };
  return new Map(daily.time.map((date, i) => [date, daily.precipitation_sum[i] ?? 0]));
}
