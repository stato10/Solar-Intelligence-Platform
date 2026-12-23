import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { formatSiteTime, resolveSiteTimeSeries, shiftLocalDate, startOfLocalDay } from "./site-time";
import {
  ConnectorContext,
  ConnectorCredentials,
  ConnectorVerifyResult,
  DailyExport,
  IntervalReading,
  InverterConnector
} from "./inverter-connector.interface";

/** Records per day at PVOutput's finest (5-minute) status interval. */
const MAX_RECORDS_PER_DAY = 288;
/** Most daily outputs a free account gets in one answer. */
const MAX_OUTPUTS = 50;
const DAY_MS = 24 * 60 * 60 * 1000;

interface StatusRecord {
  /** "YYYY-MM-DD HH:MM:00", the system's local wall-clock time. */
  label: string;
  cumulativeWh: number;
}

/**
 * Parse a `getstatus.jsp?h=1` body: records separated by ";", fields by ",".
 * Field 0 = date (yyyymmdd), 1 = time (HH:MM), 2 = energy generated so far
 * today in Wh. Records with a missing or non-numeric energy are skipped.
 */
export function parseStatusHistory(body: string): StatusRecord[] {
  const records: StatusRecord[] = [];
  for (const raw of body.trim().split(";")) {
    const fields = raw.trim().split(",");
    if (fields.length < 3) continue;
    const [date, time, energy] = fields;
    if (!/^\d{8}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) continue;
    const cumulativeWh = Number(energy);
    if (energy.trim() === "" || !Number.isFinite(cumulativeWh) || cumulativeWh < 0) continue;
    records.push({
      label: `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)} ${time}:00`,
      cumulativeWh
    });
  }
  return records;
}

/**
 * Turn one day's cumulative energy records into interval readings. Each
 * reading starts at the previous record and holds the energy added since.
 * The first record holds everything made since local midnight, so its reading
 * starts there: a late first upload loses no energy and leaves no hole. A drop in the cumulative value
 * (a counter reset or a correction) is skipped, never guessed.
 */
export function statusToReadings(records: StatusRecord[], timeZone: string): IntervalReading[] {
  const sorted = [...records].sort((a, b) => a.label.localeCompare(b.label));
  const instants = resolveSiteTimeSeries(sorted.map((r) => r.label), timeZone);
  const points = sorted
    .map((record, index) => ({ at: instants[index], wh: record.cumulativeWh }))
    .filter((p): p is { at: Date; wh: number } => p.at !== null);

  const readings: IntervalReading[] = [];
  for (let i = 0; i < points.length; i += 1) {
    const current = points[i];
    if (i === 0) {
      const midnight = startOfLocalDay(formatSiteTime(current.at, timeZone).slice(0, 10), timeZone);
      const sinceMidnight = Math.round((current.at.getTime() - midnight.getTime()) / 60_000);
      // A 00:00 record is only the day's starting point. As a reading it would
      // belong to the day before and pass for an answer about that day.
      if (sinceMidnight <= 0) continue;
      readings.push({
        timestamp: new Date(current.at.getTime() - sinceMidnight * 60_000),
        productionWh: current.wh,
        intervalMinutes: sinceMidnight
      });
      continue;
    }
    const previous = points[i - 1];
    const added = current.wh - previous.wh;
    const minutes = Math.round((current.at.getTime() - previous.at.getTime()) / 60_000);
    if (added < 0 || minutes <= 0) continue;
    readings.push({ timestamp: previous.at, productionWh: added, intervalMinutes: minutes });
  }
  return readings;
}

/**
 * Parse a `getoutput.jsp` body: 0 = date, 1 = energy generated, 3 = energy
 * exported, 4 = energy used, in Wh. PVOutput answers 0 for figures nobody
 * uploaded, so a day without consumption, or whose zero export contradicts it
 * (more was made than used), says nothing about the export.
 */
export function parseDailyOutputs(body: string): DailyExport[] {
  const days: DailyExport[] = [];
  for (const raw of body.trim().split(";")) {
    const fields = raw.trim().split(",");
    const date = fields[0];
    const [produced, exported, used] = [fields[1], fields[3], fields[4]].map((v) => (v?.trim() ? Number(v) : NaN));
    if (!/^\d{8}$/.test(date) || ![produced, exported, used].every((v) => Number.isFinite(v) && v >= 0)) continue;
    if (used === 0 || (exported === 0 && produced > used)) continue;
    days.push({ date: `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`, producedWh: produced, exportedWh: exported });
  }
  return days;
}

/** Local calendar days (yyyymmdd) that overlap [since, until] in `timeZone`. */
export function localDays(since: Date, until: Date, timeZone: string): string[] {
  const day = (ms: number) => formatSiteTime(new Date(ms), timeZone).slice(0, 10).replace(/-/g, "");
  const days = new Set<string>();
  // Step in half days so a 23- or 25-hour DST day is never skipped.
  for (let t = since.getTime(); t < until.getTime(); t += DAY_MS / 2) days.add(day(t));
  days.add(day(until.getTime()));
  return [...days];
}

/**
 * PVOutput.org adapter (ADR-0011). Uses the owner's own API key and system id.
 * API: https://pvoutput.org/help/api_specification.html
 *
 * One `getstatus` request per local day (5-minute history). Free accounts get
 * 60 requests per hour, so the 7-day backfill costs 8 and each 15-minute sync
 * costs 1-2. The daily exports cost one more a day, and 8 for the first year.
 */
@Injectable()
export class PvOutputConnector implements InverterConnector {
  readonly vendor = "pvoutput" as const;
  readonly replacesWholeDays = true;

  private readonly logger = new Logger(PvOutputConnector.name);
  private readonly baseUrl: string;

  constructor(configService: ConfigService) {
    this.baseUrl = configService.get<string>("app.pvoutput.baseUrl") ?? "https://pvoutput.org";
  }

  async verify(credentials: ConnectorCredentials): Promise<ConnectorVerifyResult> {
    if (!credentials.externalSystemId || !/^\d{1,10}$/.test(credentials.externalSystemId)) {
      return { ok: false, error: "PVOutput requires your numeric system id." };
    }
    try {
      const res = await this.request("getsystem.jsp", new URLSearchParams(), credentials);
      if (res.status === 401) return { ok: false, error: "PVOutput rejected the API key or system id." };
      if (res.status === 403) return { ok: false, error: "PVOutput rate limit reached; try again within the hour." };
      if (!res.ok) return { ok: false, error: `PVOutput responded with HTTP ${res.status}.` };
      const name = (await res.text()).split(",")[0]?.trim();
      return { ok: true, systemName: name || undefined };
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      this.logger.warn(`PVOutput verify failed: ${message}`);
      return { ok: false, error: "Could not reach PVOutput." };
    }
  }

  async fetchReadings(
    credentials: ConnectorCredentials,
    since: Date,
    until: Date,
    context?: ConnectorContext
  ): Promise<IntervalReading[]> {
    if (!credentials.externalSystemId || since >= until) return [];
    const timeZone = context?.siteTimeZone;
    if (!timeZone) throw new Error("PVOutput readings need the site time zone.");
    formatSiteTime(new Date(0), timeZone); // Validate the IANA zone before ingestion.

    const readings: IntervalReading[] = [];
    for (const day of localDays(since, until, timeZone)) {
      const params = new URLSearchParams({ d: day, h: "1", asc: "1", limit: String(MAX_RECORDS_PER_DAY) });
      const res = await this.request("getstatus.jsp", params, credentials);
      const body = await res.text();
      // "Bad request 400: No status found" is an empty day, not a failure.
      if (res.status === 400 && /no status found/i.test(body)) continue;
      if (!res.ok) throw new Error(`PVOutput getstatus returned HTTP ${res.status}`);
      readings.push(...statusToReadings(parseStatusHistory(body), timeZone));
    }
    return readings
      .filter((r) => r.timestamp >= since && r.timestamp <= until)
      .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  }

  async fetchDailyExports(credentials: ConnectorCredentials, from: string, to: string): Promise<DailyExport[]> {
    if (!credentials.externalSystemId) return [];
    const days: DailyExport[] = [];
    for (let start = from; start <= to; start = shiftLocalDate(start, MAX_OUTPUTS)) {
      const last = shiftLocalDate(start, MAX_OUTPUTS - 1);
      const params = new URLSearchParams({
        df: start.replace(/-/g, ""),
        dt: (last < to ? last : to).replace(/-/g, ""),
        limit: String(MAX_OUTPUTS)
      });
      const res = await this.request("getoutput.jsp", params, credentials);
      const body = await res.text();
      // "Bad request 400: No system or data found" is an empty range, not a failure.
      if (res.status === 400 && /no (system or data|outputs?) found/i.test(body)) continue;
      if (!res.ok) throw new Error(`PVOutput getoutput returned HTTP ${res.status}`);
      days.push(...parseDailyOutputs(body));
    }
    return days;
  }

  private request(path: string, params: URLSearchParams, credentials: ConnectorCredentials): Promise<Response> {
    const query = params.toString();
    return fetch(`${this.baseUrl}/service/r2/${path}${query ? `?${query}` : ""}`, {
      headers: {
        "X-Pvoutput-Apikey": credentials.apiKey,
        "X-Pvoutput-SystemId": credentials.externalSystemId ?? ""
      },
      signal: AbortSignal.timeout(15_000)
    });
  }
}
