/**
 * Local PVOutput simulator for development (docs/local-testing.md). Never run
 * it in production: it refuses NODE_ENV=production and listens on 127.0.0.1.
 *
 * It answers the two PVOutput endpoints the API's connector calls
 * (getsystem.jsp, getstatus.jsp) with production simulated from the site's
 * real observed weather (Open-Meteo, the same provider and plane the API's
 * loss split uses) and a chosen equipment scenario per day. Point the API at
 * it with PVOUTPUT_API_BASE_URL=http://127.0.0.1:8095 and connect the site as
 * PVOutput in Settings: verify, backfill, the 15-minute sync and the loss
 * split then run exactly as with a real system.
 *
 * Usage (from apps/api):
 *   npx ts-node scripts/dev/pvoutput-simulator.ts [--port 8095] \
 *     [--lat 32.0787 --lon 34.8969 --tz Asia/Jerusalem] [--kw 10 --tilt 20 --azimuth 180 --loss 14] \
 *     [--scenario healthy] [--day 2026-12-14=soiling ...] [--yesterday outage]
 *
 * Scenarios: healthy, soiling, string-fault, outage, gap, no-data.
 * Any API key and numeric system id are accepted.
 */
import { existsSync } from "node:fs";
import { createServer, IncomingMessage, ServerResponse } from "node:http";
import { resolve } from "node:path";
import type { ConfigService } from "@nestjs/config";
import { OpenMeteoPeriodWeatherProvider } from "../../src/integrations/providers/adapters/open-meteo-period-weather.provider";
import { formatSiteTime, shiftLocalDate } from "../../src/telemetry/connectors/site-time";
import {
  isSimScenario,
  SCENARIO_DESCRIPTIONS,
  SimScenario,
  SimWeatherHour,
  simulateDay,
  SIM_SCENARIOS,
  toStatusBody
} from "./simulated-day";

const HOST = "127.0.0.1";
/** Today's weather changes as the forecast updates; past days do not. */
const TODAY_WEATHER_TTL_MS = 10 * 60 * 1000;
const MAX_PAST_DAYS = 90;

function args(name: string): string[] {
  const values: string[] = [];
  process.argv.forEach((value, index) => {
    if (value === `--${name}` && process.argv[index + 1] !== undefined) values.push(process.argv[index + 1]);
  });
  return values;
}
const arg = (name: string): string | undefined => args(name).at(-1);

function numberArg(name: string, fallback: number, min: number, max: number): number {
  const raw = arg(name);
  const value = raw === undefined ? fallback : Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) throw new Error(`--${name} must be a number from ${min} to ${max}.`);
  return value;
}

function scenarioArg(value: string, flag: string): SimScenario {
  if (!isSimScenario(value)) throw new Error(`${flag}: unknown scenario "${value}". Use one of: ${SIM_SCENARIOS.join(", ")}.`);
  return value;
}

interface SimConfig {
  port: number;
  site: { latitude: number; longitude: number; timezone: string; tilt: number; azimuth: number };
  system: { systemSizeKw: number; lossPercent: number };
  defaultScenario: SimScenario;
  dayScenarios: Map<string, SimScenario>;
  yesterdayScenario?: SimScenario;
}

function readConfig(): SimConfig {
  const timezone = arg("tz") ?? "Asia/Jerusalem";
  formatSiteTime(new Date(0), timezone); // throws on an unknown zone
  const dayScenarios = new Map<string, SimScenario>();
  for (const entry of args("day")) {
    const [date, scenario] = entry.split("=");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? "")) throw new Error(`--day ${entry}: expected YYYY-MM-DD=scenario.`);
    dayScenarios.set(date, scenarioArg(scenario ?? "", `--day ${entry}`));
  }
  const yesterday = arg("yesterday");
  return {
    port: numberArg("port", 8095, 1024, 65535),
    site: {
      latitude: numberArg("lat", 32.0787, -90, 90),
      longitude: numberArg("lon", 34.8969, -180, 180),
      timezone,
      tilt: numberArg("tilt", 20, 0, 90),
      azimuth: numberArg("azimuth", 180, 0, 360)
    },
    system: { systemSizeKw: numberArg("kw", 10, 0.1, 1000), lossPercent: numberArg("loss", 14, 0, 99) },
    defaultScenario: scenarioArg(arg("scenario") ?? "healthy", "--scenario"),
    dayScenarios,
    yesterdayScenario: yesterday === undefined ? undefined : scenarioArg(yesterday, "--yesterday")
  };
}

/** Same weather hosts as the API (OPEN_METEO_BASE_URL / OPEN_METEO_ARCHIVE_BASE_URL), so both see the same day. */
const weatherConfig = {
  get: (key: string) =>
    ({
      "app.openMeteo.baseUrl": process.env.OPEN_METEO_BASE_URL,
      "app.openMeteo.archiveBaseUrl": process.env.OPEN_METEO_ARCHIVE_BASE_URL
    })[key]
} as unknown as ConfigService;

class Simulator {
  private readonly weather = new OpenMeteoPeriodWeatherProvider(weatherConfig);
  /** `forecast`: fetched while the date was today, so it must be fetched again once the day is over. */
  private readonly cache = new Map<string, { hours: SimWeatherHour[]; at: number; forecast: boolean }>();

  constructor(private readonly config: SimConfig) {}

  today(): string {
    return formatSiteTime(new Date(), this.config.site.timezone).slice(0, 10);
  }

  scenarioFor(date: string): SimScenario {
    const explicit = this.config.dayScenarios.get(date);
    if (explicit) return explicit;
    if (this.config.yesterdayScenario && date === shiftLocalDate(this.today(), -1)) return this.config.yesterdayScenario;
    return this.config.defaultScenario;
  }

  async statusBody(date: string): Promise<string> {
    const today = this.today();
    if (date > today || date < shiftLocalDate(today, -MAX_PAST_DAYS)) return "";
    const nowLabel = formatSiteTime(new Date(), this.config.site.timezone);
    const untilMinute =
      date === today ? Number(nowLabel.slice(11, 13)) * 60 + Number(nowLabel.slice(14, 16)) : undefined;
    const records = simulateDay({
      date,
      hours: await this.hours(date, date === today),
      system: this.config.system,
      scenario: this.scenarioFor(date),
      untilMinute
    });
    return toStatusBody(date, records, this.config.system.systemSizeKw);
  }

  private async hours(date: string, isToday: boolean): Promise<SimWeatherHour[]> {
    const cached = this.cache.get(date);
    const fresh = isToday ? Date.now() - (cached?.at ?? 0) < TODAY_WEATHER_TTL_MS : cached?.forecast === false;
    if (cached && fresh) return cached.hours;
    const hours = await this.weather.getDay({ ...this.config.site, date }, { timeoutMs: 10_000 });
    const mapped = hours.map((h) => ({ time: h.time, gti: h.gti, temperatureC: h.temperatureC }));
    this.cache.set(date, { hours: mapped, at: Date.now(), forecast: isToday });
    return mapped;
  }

  status() {
    const today = this.today();
    return {
      site: this.config.site,
      system: this.config.system,
      today,
      lastSevenDays: Array.from({ length: 8 }, (_, i) => {
        const date = shiftLocalDate(today, -i);
        const scenario = this.scenarioFor(date);
        return { date, scenario, meaning: SCENARIO_DESCRIPTIONS[scenario] };
      })
    };
  }
}

/** yyyymmdd that names a real calendar day (20261340 and 20260230 do not). */
function isCalendarDate(raw: string, date: string): boolean {
  if (!/^\d{8}$/.test(raw)) return false;
  const parsed = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === date;
}

function send(res: ServerResponse, status: number, body: string, type = "text/plain; charset=utf-8"): void {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(body);
}

async function handle(sim: Simulator, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", `http://${HOST}`);
  if (req.method !== "GET") return send(res, 405, "Method not allowed");
  if (url.pathname === "/" || url.pathname === "/sim/status") {
    return send(res, 200, JSON.stringify(sim.status(), null, 2), "application/json");
  }

  // PVOutput's own checks: a key and a numeric system id in the headers.
  const key = req.headers["x-pvoutput-apikey"];
  const systemId = req.headers["x-pvoutput-systemid"];
  if (typeof key !== "string" || key.trim() === "" || typeof systemId !== "string" || !/^\d{1,10}$/.test(systemId)) {
    return send(res, 401, "Unauthorized 401: Invalid API Key");
  }

  if (url.pathname === "/service/r2/getsystem.jsp") {
    const watts = Math.round(sim.status().system.systemSizeKw * 1000);
    return send(res, 200, `Simulated PV (dev),${watts},,0,0,,0,0,S,20,0,,0,0,5,0`);
  }
  if (url.pathname === "/service/r2/getstatus.jsp") {
    const d = url.searchParams.get("d") ?? "";
    const date = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
    if (!isCalendarDate(d, date)) return send(res, 400, "Bad request 400: Invalid date");
    const body = await sim.statusBody(date);
    return body === "" ? send(res, 400, "Bad request 400: No status found") : send(res, 200, body);
  }
  return send(res, 404, "Not found");
}

function main(): void {
  if (process.env.NODE_ENV === "production") {
    throw new Error("The PVOutput simulator is a development tool and does not run with NODE_ENV=production.");
  }
  // Same .env as the API (repo root), so both read the same weather hosts. Shell variables win.
  const envFile = resolve(__dirname, "../../../../.env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const config = readConfig();
  const sim = new Simulator(config);
  const server = createServer((req, res) => {
    handle(sim, req, res).catch((error: unknown) => {
      console.error(`Simulator request failed: ${error instanceof Error ? error.message : "unknown error"}`);
      if (!res.headersSent) send(res, 502, "Weather unavailable");
    });
  });
  server.listen(config.port, HOST, () => {
    console.log(`PVOutput simulator on http://${HOST}:${config.port}`);
    console.log(`Set PVOUTPUT_API_BASE_URL=http://${HOST}:${config.port} in .env and restart the API.`);
    console.log(JSON.stringify(sim.status(), null, 2));
  });
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
