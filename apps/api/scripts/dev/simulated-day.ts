import { effectiveHourKwhM2, REFLECTION_LOSS } from "../../src/data-ingestion/period-weather";

/**
 * Simulated PVOutput days for local testing (docs/local-testing.md). Pure;
 * kept out of src/ so it never ships in the API build:
 * the dev simulator (scripts/dev/pvoutput-simulator.ts) feeds it the site's
 * observed hourly weather and serves the result in PVOutput's getstatus
 * format, so the real connector, sync and loss split run end to end without
 * an inverter. Never used by the API itself.
 */

/** What happened to the equipment on a simulated day. */
export const SIM_SCENARIOS = ["healthy", "soiling", "string-fault", "outage", "gap", "no-data"] as const;
export type SimScenario = (typeof SIM_SCENARIOS)[number];

export const SCENARIO_DESCRIPTIONS: Record<SimScenario, string> = {
  healthy: "Produces what the weather allows (equipment part near 0)",
  soiling: "Dirty panels: 15% less all day",
  "string-fault": "One of three strings down: 33% less all day",
  outage: "Inverter off 11:00-14:00; the counter stays flat",
  gap: "Logger offline from 12:00: no uploads for the rest of the day (the day is not trusted)",
  "no-data": "Nothing uploaded that day"
};

export const isSimScenario = (value: string): value is SimScenario =>
  (SIM_SCENARIOS as readonly string[]).includes(value);

export interface SimSystem {
  systemSizeKw: number;
  lossPercent: number;
}

/** One hour of weather. `time` is the local hour label "YYYY-MM-DDTHH:00"; values are the mean of the hour before it (Open-Meteo). */
export interface SimWeatherHour {
  time: string;
  gti: number | null;
  temperatureC: number | null;
}

export interface SimulatedDayInput {
  /** Local date, YYYY-MM-DD. */
  date: string;
  hours: SimWeatherHour[];
  system: SimSystem;
  scenario: SimScenario;
  /** Last local minute of the day to report (today: now). Default: the whole day. */
  untilMinute?: number;
}

export interface SimRecord {
  /** Local minute of the day at the end of the 5-minute slot, 5..1440. */
  minute: number;
  cumulativeWh: number;
  powerW: number;
}

const SLOT_MINUTES = 5;
const SLOTS_PER_HOUR = 60 / SLOT_MINUTES;
const MINUTES_PER_DAY = 24 * 60;
/** Slot-to-slot noise, ±1.5 %, deterministic per date and slot. */
const NOISE = 0.015;

/** Production factor of a slot ending at `minute` under a scenario (null = no upload). */
export function scenarioFactor(scenario: SimScenario, minute: number): number | null {
  switch (scenario) {
    case "healthy":
      return 1;
    case "soiling":
      return 0.85;
    case "string-fault":
      return 2 / 3;
    case "outage":
      return minute > 11 * 60 && minute <= 14 * 60 ? 0 : 1;
    case "gap":
      // A gap followed by more uploads is no data loss (the counter keeps
      // counting), so the logger stays offline until the end of the day.
      return minute > 12 * 60 ? null : 1;
    case "no-data":
      return null;
  }
}

/** Deterministic noise in [-NOISE, NOISE] from the date and slot (no randomness, repeatable syncs). */
export function slotNoise(date: string, minute: number): number {
  let hash = 2166136261;
  for (const char of `${date}#${minute}`) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (((hash >>> 0) % 10_001) / 10_000 - 0.5) * 2 * NOISE;
}

/**
 * The 5-minute cumulative energy records of one simulated day. A healthy day
 * produces exactly the API's weather-adjusted baseline (same temperature and
 * reflection model) up to the noise, so the loss split's equipment part shows
 * only what the scenario took away. Records start at the first producing slot,
 * as a real PVOutput upload does. Hours without weather produce nothing.
 */
export function simulateDay(input: SimulatedDayInput): SimRecord[] {
  const { date, hours, system, scenario } = input;
  const untilMinute = Math.min(input.untilMinute ?? MINUTES_PER_DAY, MINUTES_PER_DAY);
  const derate = (1 - REFLECTION_LOSS) * (1 - system.lossPercent / 100);
  const byHourEnd = new Map<number, SimWeatherHour>();
  for (const hour of hours) {
    if (!hour.time.startsWith(date)) continue;
    const hh = Number(hour.time.slice(11, 13));
    if (Number.isInteger(hh)) byHourEnd.set(hh === 0 ? 0 : hh * 60, hour);
  }

  const records: SimRecord[] = [];
  let cumulativeWh = 0;
  let started = false;
  for (let minute = SLOT_MINUTES; minute <= untilMinute; minute += SLOT_MINUTES) {
    // The slot belongs to the hour whose label is the next full hour.
    const weather = byHourEnd.get(Math.ceil(minute / 60) * 60);
    const gti = weather?.gti ?? null;
    const temperature = weather?.temperatureC ?? null;
    const hourKwh =
      gti === null || temperature === null || gti <= 0
        ? 0
        : system.systemSizeKw * Math.max(effectiveHourKwhM2(gti, temperature), 0) * derate;
    const factor = scenarioFactor(scenario, minute);
    if (factor === null) continue;
    const slotWh = (hourKwh * 1000 * factor * (1 + slotNoise(date, minute))) / SLOTS_PER_HOUR;
    if (!started && slotWh <= 0) continue;
    started = true;
    cumulativeWh += slotWh;
    records.push({ minute, cumulativeWh: Math.round(cumulativeWh), powerW: Math.round(slotWh * SLOTS_PER_HOUR) });
  }
  // Drop the trailing night records a real upload would not have.
  while (records.length > 1 && records[records.length - 1].powerW === 0) records.pop();
  return records;
}

const pad = (value: number) => String(value).padStart(2, "0");

/**
 * PVOutput `getstatus.jsp?h=1` body for one day: records separated by ";",
 * fields date (yyyymmdd), time (HH:MM), energy so far today (Wh),
 * efficiency (Wh/W), power (W). Ascending order (asc=1). Empty when there is
 * no record, which the simulator answers as "No status found".
 */
export function toStatusBody(date: string, records: SimRecord[], systemSizeKw: number): string {
  const day = date.replace(/-/g, "");
  return records
    .filter((r) => r.minute < MINUTES_PER_DAY)
    .map((r) => {
      const time = `${pad(Math.floor(r.minute / 60))}:${pad(r.minute % 60)}`;
      const efficiency = (r.cumulativeWh / (systemSizeKw * 1000)).toFixed(3);
      return `${day},${time},${r.cumulativeWh},${efficiency},${r.powerW}`;
    })
    .join(";");
}
