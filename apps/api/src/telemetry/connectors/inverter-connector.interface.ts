/**
 * Vendor-neutral inverter connector contract (Phase 9).
 *
 * Each vendor adapter (SolarEdge, Enphase, mock, ...) translates its
 * monitoring API into interval energy readings. The telemetry service
 * only speaks this interface, so adding a vendor never touches the
 * ingestion or dashboard layers.
 */

export type InverterVendorId = "solaredge" | "enphase" | "fronius" | "sma" | "pvoutput" | "mock";

export interface ConnectorCredentials {
  /** Vendor API key / token (decrypted). */
  apiKey: string;
  /** Vendor-side plant/site identifier (e.g. SolarEdge site id). */
  externalSystemId?: string;
}

/** Site facts a connector may need; loaded by the server, never from the client. */
export interface ConnectorContext {
  /** IANA time zone of the site, for vendors that report local wall-clock times. */
  siteTimeZone: string;
}

export interface ConnectorVerifyResult {
  ok: boolean;
  /** Human-readable failure reason when ok = false. */
  error?: string;
  /** Vendor-reported system name, if the API exposes one. */
  systemName?: string;
}

export interface IntervalReading {
  /** Interval start, UTC. */
  timestamp: Date;
  /** Energy produced during the interval, watt-hours. */
  productionWh: number;
  intervalMinutes: number;
}

/** One full site-local day for which the vendor reports both figures, watt-hours. */
export interface DailyExport {
  /** YYYY-MM-DD. */
  date: string;
  producedWh: number;
  exportedWh: number;
}

export interface InverterConnector {
  readonly vendor: InverterVendorId;

  /**
   * True when the vendor's intervals can be cut differently on each read
   * (PVOutput's cumulative records). A sync then replaces each local day the
   * answer covers, instead of correcting single intervals.
   */
  readonly replacesWholeDays?: boolean;

  /** Cheap credential/reachability check used when a connection is created. */
  verify(credentials: ConnectorCredentials): Promise<ConnectorVerifyResult>;

  /**
   * Fetch interval production readings in [since, until].
   * Implementations must return readings sorted ascending by timestamp
   * and must not throw for empty ranges (return []).
   */
  fetchReadings(
    credentials: ConnectorCredentials,
    since: Date,
    until: Date,
    context?: ConnectorContext
  ): Promise<IntervalReading[]>;

  /**
   * Produced and sold energy per day, for local dates [from, to] (at most a
   * year). Only for vendors that can report a grid meter; [] for a site
   * without one. Zeros are passed on as reported: some vendors answer 0 for an
   * export they do not know, and the self-use calculation deals with that.
   */
  fetchDailyExports?(credentials: ConnectorCredentials, from: string, to: string): Promise<DailyExport[]>;
}
