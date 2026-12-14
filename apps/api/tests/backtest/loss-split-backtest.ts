/**
 * Loss-split backtest on real data (ADR-0011). Not part of CI: it needs network
 * access to pvoutput.org and the Open-Meteo APIs, and a PVOutput API key.
 *
 * For each past day it takes measured production from PVOutput and that day's
 * observed weather (plane-of-array irradiance) from Open-Meteo, and runs the
 * same pure functions the API uses to split the gap into weather error and
 * equipment correction. It checks the method (cloudy days should land on
 * weather, not equipment), not a site.
 *
 * Usage (from apps/api):
 *   NODE_USE_ENV_PROXY=1 PVOUTPUT_API_KEY=... PVOUTPUT_SYSTEM_ID=<your system id> \
 *   npx ts-node tests/backtest/loss-split-backtest.ts --days 14 [--sid <system to read>] \
 *     [--lat 32.08 --lon 34.78] [--tz Asia/Jerusalem] [--expected-kwh 20] \
 *     [--kw 10 --tilt 20 --azimuth 180] [--loss 14]
 *
 * NODE_USE_ENV_PROXY=1 makes Node's fetch use HTTPS_PROXY; behind a proxy that
 * injects the key, without it PVOutput answers 401. With the key injected,
 * only PVOUTPUT_SYSTEM_ID is needed. Reading another owner's system (--sid)
 * needs a PVOutput donation account.
 *
 * System size, tilt and orientation default to the PVOutput system's own
 * (getsystem.jsp). Expected kWh: without --expected-kwh, the mean
 * weather-adjusted baseline of the days stands in for the typical day.
 */
import { attributeLoss, clampRatio } from "../../src/engine/loss.engine";
import { summarizeDaylightWeather, weatherAdjustedDayKwh } from "../../src/data-ingestion/period-weather";
import { OpenMeteoPeriodWeatherProvider } from "../../src/integrations/providers/adapters/open-meteo-period-weather.provider";
import { parseStatusHistory, statusToReadings } from "../../src/telemetry/connectors/pvoutput.connector";
import { formatSiteTime } from "../../src/telemetry/connectors/site-time";
import type { ConfigService } from "@nestjs/config";

const DAY_MS = 24 * 60 * 60 * 1000;
/** PVOutput orientation letters to azimuth from north. */
const COMPASS: Record<string, number> = { N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315 };

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function pvoutput(path: string, params: Record<string, string>): Promise<string> {
  const headers: Record<string, string> = { "X-Pvoutput-SystemId": process.env.PVOUTPUT_SYSTEM_ID ?? "" };
  if (process.env.PVOUTPUT_API_KEY) headers["X-Pvoutput-Apikey"] = process.env.PVOUTPUT_API_KEY;
  const res = await fetch(`https://pvoutput.org/service/r2/${path}?${new URLSearchParams(params).toString()}`, {
    headers,
    signal: AbortSignal.timeout(15_000)
  });
  const body = await res.text();
  if (res.status === 400 && /no status found/i.test(body)) return "";
  if (!res.ok) throw new Error(`PVOutput ${path} returned HTTP ${res.status}: ${body.slice(0, 80)}`);
  return body;
}

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;

function pearson(xs: number[], ys: number[]): number {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i += 1) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return sxx === 0 || syy === 0 ? Number.NaN : sxy / Math.sqrt(sxx * syy);
}

async function main(): Promise<void> {
  if (!process.env.PVOUTPUT_SYSTEM_ID) throw new Error("Set PVOUTPUT_SYSTEM_ID (your own PVOutput system id).");
  const sid = arg("sid") ?? process.env.PVOUTPUT_SYSTEM_ID;
  const days = Math.min(Math.max(Number(arg("days") ?? 14), 1), 60);
  const tz = arg("tz") ?? "Asia/Jerusalem";

  // getsystem.jsp: size (W) 1, orientation 9, tilt 10, latitude 13, longitude 14.
  // Only asked for when an argument is missing (reading another system needs a donation account).
  const needed = ["lat", "lon", "kw", "tilt", "azimuth"];
  const fields = needed.every((name) => arg(name) !== undefined)
    ? []
    : (await pvoutput("getsystem.jsp", sid === process.env.PVOUTPUT_SYSTEM_ID ? {} : { sid1: sid })).split(",");
  const pick = (name: string, fallback: number) => (arg(name) !== undefined ? Number(arg(name)) : fallback);
  const lat = pick("lat", Number(fields[13]));
  const lon = pick("lon", Number(fields[14]));
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error("No location; pass --lat and --lon.");
  const kw = pick("kw", Number(fields[1]) / 1000);
  const tilt = pick("tilt", Number(fields[10]));
  const azimuth = pick("azimuth", COMPASS[fields[9]?.split("/")[0] ?? ""] ?? Number.NaN);
  const lossPercent = pick("loss", 14);
  if (![kw, tilt, azimuth].every(Number.isFinite)) throw new Error("No system size/orientation; pass --kw, --tilt and --azimuth.");
  if (!Number.isFinite(lossPercent) || lossPercent < 0 || lossPercent >= 100) throw new Error("--loss must be 0-99.");

  const weatherProvider = new OpenMeteoPeriodWeatherProvider({ get: () => undefined } as unknown as ConfigService);
  const rows: Array<{ date: string; actualKwh: number; baselineKwh: number; cloud: number }> = [];

  for (let back = days; back >= 1; back -= 1) {
    const date = formatSiteTime(new Date(Date.now() - back * DAY_MS), tz).slice(0, 10);
    const params: Record<string, string> = { d: date.replace(/-/g, ""), h: "1", asc: "1", limit: "288" };
    if (sid !== process.env.PVOUTPUT_SYSTEM_ID) params.sid1 = sid;
    const readings = statusToReadings(parseStatusHistory(await pvoutput("getstatus.jsp", params)), tz);
    if (readings.length === 0) {
      console.log(`${date}: no PVOutput status, skipped`);
      continue;
    }
    const weather = summarizeDaylightWeather(
      await weatherProvider.getDay({ latitude: lat, longitude: lon, date, timezone: tz, tilt, azimuth })
    );
    const baselineKwh = weather
      ? weatherAdjustedDayKwh({ systemSizeKw: kw, lossPercent, effectiveIrradiationKwhM2: weather.effectiveIrradiationKwhM2 })
      : null;
    if (!weather || baselineKwh === null) {
      console.log(`${date}: incomplete weather, skipped`);
      continue;
    }
    rows.push({
      date,
      actualKwh: readings.reduce((sum, r) => sum + r.productionWh, 0) / 1000,
      baselineKwh,
      cloud: weather.cloudCoverPercent
    });
  }
  if (rows.length < 3) throw new Error(`Only ${rows.length} usable days; need at least 3.`);

  const expectedKwh = Number(arg("expected-kwh")) || rows.reduce((sum, r) => sum + r.baselineKwh, 0) / rows.length;
  const tariff = { currency: "ILS" as const, importRate: 0.6, exportRate: 0.2 };

  console.log(
    `\nSystem ${sid}: ${kw} kW, tilt ${tilt}, azimuth ${azimuth}, at ${round(lat, 3)},${round(lon, 3)} (${tz}); expected ${round(expectedKwh)} kWh/day\n`
  );
  console.log("date        actual  baseline  cloud%  weatherErr  equipment");
  const clouds: number[] = [];
  const equipment: number[] = [];
  for (const row of rows) {
    const split = attributeLoss(
      {
        mode: "real",
        expectedKwh,
        actualKwh: row.actualKwh,
        tariff,
        weather: { source: "observed", basis: "period" },
        weatherAdjustedExpectedKwh: row.baselineKwh
      },
      clampRatio(0.7)
    );
    if (!split.available) continue;
    clouds.push(row.cloud);
    equipment.push(split.equipmentCorrectionKwh);
    console.log(
      `${row.date}  ${String(round(row.actualKwh)).padStart(6)}  ${String(round(row.baselineKwh)).padStart(8)}  ${String(round(row.cloud, 0)).padStart(6)}  ${String(split.weatherErrorKwh).padStart(10)}  ${String(split.equipmentCorrectionKwh).padStart(9)}`
    );
  }
  const r = pearson(clouds, equipment);
  console.log(`\nCorrelation of cloud cover with the equipment part: ${round(r)} (near 0 = weather is not leaking into equipment)`);
  console.log(`Mean equipment part: ${round(equipment.reduce((a, b) => a + b, 0) / equipment.length)} kWh/day (negative = the baseline is too pessimistic)`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
