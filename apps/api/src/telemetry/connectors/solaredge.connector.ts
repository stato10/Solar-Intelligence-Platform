import { Injectable, Logger } from "@nestjs/common";
import { formatSiteTime, resolveSiteTimeSeries } from "./site-time";
import {
  ConnectorCredentials,
  ConnectorVerifyResult,
  DailyExport,
  IntervalReading,
  InverterConnector
} from "./inverter-connector.interface";

interface SolarEdgeEnergyValue {
  date: string; // "2026-09-01 11:15:00" in the site's local time
  value: number | null; // Wh for the interval
}

interface SolarEdgeEnergyResponse {
  energy?: {
    timeUnit?: string;
    unit?: string;
    values?: SolarEdgeEnergyValue[];
  };
}

interface SolarEdgeEnergyDetailsResponse {
  energyDetails?: {
    timeUnit?: string;
    unit?: string;
    meters?: { type?: string; values?: { date: string; value?: number | null }[] }[];
  };
}

interface SolarEdgeDetailsResponse {
  details?: { id?: number; name?: string; status?: string; location?: { timeZone?: string } };
}

const isEnergy = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;

/**
 * SolarEdge Monitoring API adapter.
 * Docs: https://knowledge-center.solaredge.com/sites/kc/files/se_monitoring_api.pdf
 *
 * Each scheduled sync fetches details (timezone) and energy (yesterday
 * and today in one call, for late uploads): 192 requests/day per site, before manual syncs or connection checks.
 * The daily exports add one request a day.
 */
@Injectable()
export class SolarEdgeConnector implements InverterConnector {
  readonly vendor = "solaredge" as const;

  private readonly logger = new Logger(SolarEdgeConnector.name);
  private readonly baseUrl =
    process.env.SOLAREDGE_API_BASE_URL ?? "https://monitoringapi.solaredge.com";

  async verify(credentials: ConnectorCredentials): Promise<ConnectorVerifyResult> {
    if (!credentials.externalSystemId) {
      return { ok: false, error: "SolarEdge requires the site id from your monitoring portal." };
    }
    try {
      const url = `${this.baseUrl}/site/${encodeURIComponent(credentials.externalSystemId)}/details?api_key=${encodeURIComponent(credentials.apiKey)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (res.status === 403 || res.status === 401) {
        return { ok: false, error: "SolarEdge rejected the API key." };
      }
      if (!res.ok) {
        return { ok: false, error: `SolarEdge responded with HTTP ${res.status}.` };
      }
      const body = (await res.json()) as SolarEdgeDetailsResponse;
      this.siteTimeZone(body);
      return { ok: true, systemName: body.details?.name };
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      this.logger.warn(`SolarEdge verify failed: ${message}`);
      return { ok: false, error: `Could not reach SolarEdge: ${message}` };
    }
  }

  async fetchReadings(
    credentials: ConnectorCredentials,
    since: Date,
    until: Date
  ): Promise<IntervalReading[]> {
    if (!credentials.externalSystemId) return [];
    if (since >= until) return [];
    const detailsUrl = `${this.baseUrl}/site/${encodeURIComponent(credentials.externalSystemId)}/details?api_key=${encodeURIComponent(credentials.apiKey)}`;
    const detailsResponse = await fetch(detailsUrl, { signal: AbortSignal.timeout(10_000) });
    if (!detailsResponse.ok) throw new Error(`SolarEdge details endpoint returned HTTP ${detailsResponse.status}`);
    const timeZone = this.siteTimeZone(await detailsResponse.json() as SolarEdgeDetailsResponse);
    const params = new URLSearchParams({
      api_key: credentials.apiKey,
      timeUnit: "QUARTER_OF_AN_HOUR",
      startTime: formatSiteTime(since, timeZone),
      endTime: formatSiteTime(until, timeZone)
    });
    const url = `${this.baseUrl}/site/${encodeURIComponent(credentials.externalSystemId)}/energy?${params.toString()}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) {
      throw new Error(`SolarEdge energy endpoint returned HTTP ${res.status}`);
    }
    const body = (await res.json()) as SolarEdgeEnergyResponse;
    if (body.energy?.unit !== "Wh" || body.energy?.timeUnit !== "QUARTER_OF_AN_HOUR") {
      throw new Error("SolarEdge returned an unsupported energy unit or interval.");
    }
    const values = body.energy?.values ?? [];
    // Resolve times over the full ordered series (including null values) so
    // the repeated autumn hour maps to its earlier and later instants.
    const instants = resolveSiteTimeSeries(values.map((v) => v.date), timeZone);
    return values
      .map((v, index) => ({ value: v.value, timestamp: instants[index] }))
      .filter((v): v is { value: number; timestamp: Date } =>
        v.timestamp !== null && v.value !== null && Number.isFinite(v.value) && v.value >= 0)
      .map((v) => ({
        timestamp: v.timestamp,
        productionWh: v.value,
        intervalMinutes: 15
      }))
      // The interval in progress is not complete yet; the next sync reads it.
      .filter((r) => r.timestamp >= since && r.timestamp.getTime() + r.intervalMinutes * 60_000 <= until.getTime())
      .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  }

  /** `energyDetails` by day; the FeedIn meter exists only when the site has an energy meter. */
  async fetchDailyExports(credentials: ConnectorCredentials, from: string, to: string): Promise<DailyExport[]> {
    if (!credentials.externalSystemId) return [];
    const params = new URLSearchParams({
      api_key: credentials.apiKey,
      meters: "PRODUCTION,FEEDIN",
      timeUnit: "DAY",
      startTime: `${from} 00:00:00`,
      endTime: `${to} 23:59:59`
    });
    const res = await fetch(
      `${this.baseUrl}/site/${encodeURIComponent(credentials.externalSystemId)}/energyDetails?${params.toString()}`,
      { signal: AbortSignal.timeout(15_000) }
    );
    if (!res.ok) throw new Error(`SolarEdge energyDetails endpoint returned HTTP ${res.status}`);
    const details = ((await res.json()) as SolarEdgeEnergyDetailsResponse).energyDetails;
    if (details?.unit !== "Wh" || details.timeUnit !== "DAY") {
      throw new Error("SolarEdge returned an unsupported energy unit or interval.");
    }
    const byDate = (type: string) =>
      new Map((details.meters?.find((m) => m.type?.toLowerCase() === type)?.values ?? []).map((v) => [v.date.slice(0, 10), v.value]));
    const exported = byDate("feedin");
    const days: DailyExport[] = [];
    for (const [date, producedWh] of byDate("production")) {
      const exportedWh = exported.get(date);
      if (date >= from && date <= to && isEnergy(producedWh) && isEnergy(exportedWh)) days.push({ date, producedWh, exportedWh });
    }
    return days;
  }

  private siteTimeZone(body: SolarEdgeDetailsResponse): string {
    const timeZone = body.details?.location?.timeZone;
    if (!timeZone) throw new Error("SolarEdge site timezone is missing; cannot safely import readings.");
    formatSiteTime(new Date(0), timeZone); // Validate the IANA zone before ingestion.
    return timeZone;
  }
}
