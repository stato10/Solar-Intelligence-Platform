import { BadRequestException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { SitesService } from "../domain/sites/sites.service";
import { PrismaService } from "../prisma/prisma.service";
import { ConnectorFactory } from "./connectors/connector.factory";
import { IntervalReading, InverterVendorId } from "./connectors/inverter-connector.interface";
import { localDayOf, shiftLocalDate } from "./connectors/site-time";
import { decryptCredential, encryptCredential } from "./credential-crypto";
import { CreateConnectionDto } from "./dto/create-connection.dto";
import { readingChanges } from "./reading-changes";

/** Connection shape safe to return to clients (no credentials). */
export interface ConnectionView {
  siteId: string;
  vendor: InverterVendorId;
  externalSystemId: string | null;
  status: "pending" | "active" | "error" | "disconnected";
  lastSyncAt: string | null;
  lastError: string | null;
  createdAt: string;
}

export interface TelemetrySummary {
  connected: boolean;
  vendor: InverterVendorId | null;
  status: ConnectionView["status"] | null;
  lastReadingAt: string | null;
  last24hKwh: number | null;
  /** True when the newest reading is older than 2 hours. */
  stale: boolean;
}

const BACKFILL_DAYS = 7;
/** Daily exports cover a year, so the self-use share is not one season's (ADR-0016). */
const EXPORT_BACKFILL_DAYS = 365;
/** Recent days are read again for late uploads and corrections. */
const EXPORT_OVERLAP_DAYS = 7;
/** Re-fetch overlap so late vendor updates are corrected on the next sync. */
const SYNC_OVERLAP_MS = 60 * 60 * 1000;

/**
 * Start of the readings a sync asks for: whole local days, from yesterday or,
 * after a longer break, from the day of the last sync. Vendors correct
 * intervals and receive late uploads, so the recent days are always read again.
 */
export function syncSince(input: { lastSyncAt: Date | null; until: Date; timeZone: string }): Date {
  const { lastSyncAt, until, timeZone } = input;
  const since = lastSyncAt
    ? new Date(lastSyncAt.getTime() - SYNC_OVERLAP_MS)
    : new Date(until.getTime() - BACKFILL_DAYS * 24 * 60 * 60 * 1000);
  const yesterday = localDayOf(new Date(localDayOf(until, timeZone).start.getTime() - 1), timeZone);
  return since < yesterday.start ? localDayOf(since, timeZone).start : yesterday.start;
}

@Injectable()
export class TelemetryService {
  private readonly logger = new Logger(TelemetryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sitesService: SitesService,
    private readonly connectorFactory: ConnectorFactory
  ) {}

  async createConnection(dto: CreateConnectionDto, requesterId?: string): Promise<ConnectionView> {
    await this.sitesService.findOne(dto.siteId, requesterId);

    const connector = this.connectorFactory.forVendor(dto.vendor);
    const verify = await connector.verify({
      apiKey: dto.apiKey,
      externalSystemId: dto.externalSystemId
    });
    if (!verify.ok) {
      throw new BadRequestException(verify.error ?? "Inverter verification failed.");
    }

    const externalSystemId = dto.externalSystemId ?? null;
    const previous = await this.prisma.inverterConnection.findUnique({ where: { siteId: dto.siteId } });
    const switched = previous !== null &&
      (previous.vendor !== dto.vendor || previous.externalSystemId !== externalSystemId);

    const record = await this.prisma.inverterConnection.upsert({
      where: { siteId: dto.siteId },
      create: {
        siteId: dto.siteId,
        vendor: dto.vendor,
        externalSystemId,
        apiKeyEncrypted: encryptCredential(dto.apiKey),
        status: "active"
      },
      update: {
        vendor: dto.vendor,
        externalSystemId,
        apiKeyEncrypted: encryptCredential(dto.apiKey),
        status: "active",
        lastError: null,
        // Another inverter starts with its own backfill.
        ...(switched ? { lastSyncAt: null, exportCheckedAt: null } : {})
      }
    });

    // The vendor may now report another home's meter, so its year is read again.
    // After the switch: an export sync still running for the old one stores nothing more.
    if (previous === null || switched) {
      await this.prisma.siteDayExport.deleteMany({ where: { siteId: dto.siteId, source: dto.vendor } });
    }

    // Initial backfill runs inline so the dashboard has data immediately
    // after connecting; failures downgrade status but don't block creation.
    try {
      await this.syncSite(dto.siteId);
    } catch (error) {
      this.logger.warn(
        `Initial telemetry backfill failed for site ${dto.siteId}: ${
          error instanceof Error ? error.message : "unknown"
        }`
      );
    }

    return this.toView({ ...record, status: "active" });
  }

  async getConnection(siteId: string, requesterId?: string): Promise<ConnectionView | null> {
    await this.sitesService.findOne(siteId, requesterId);
    const record = await this.prisma.inverterConnection.findUnique({ where: { siteId } });
    return record ? this.toView(record) : null;
  }

  async deleteConnection(siteId: string, requesterId?: string): Promise<void> {
    await this.sitesService.findOne(siteId, requesterId);
    const record = await this.prisma.inverterConnection.findUnique({ where: { siteId } });
    if (!record) {
      throw new NotFoundException(`No inverter connection for site ${siteId}`);
    }
    await this.prisma.inverterConnection.delete({ where: { siteId } });
  }

  /**
   * Pull new readings for one site. Used by the manual sync endpoint,
   * connection creation (backfill), and the 15-minute scheduler.
   */
  async syncSite(siteId: string, requesterId?: string): Promise<{ inserted: number }> {
    if (requesterId !== undefined) {
      await this.sitesService.findOne(siteId, requesterId);
    }
    const connection = await this.prisma.inverterConnection.findUnique({ where: { siteId } });
    if (!connection) {
      throw new NotFoundException(`No inverter connection for site ${siteId}`);
    }
    if (connection.status === "disconnected") {
      return { inserted: 0 };
    }

    const connector = this.connectorFactory.forVendor(connection.vendor as InverterVendorId);
    const until = new Date();
    const siteTimeZone = await this.siteTimeZone(siteId);
    const since = syncSince({ lastSyncAt: connection.lastSyncAt, until, timeZone: siteTimeZone });

    try {
      const readings = await connector.fetchReadings(
        {
          apiKey: decryptCredential(connection.apiKeyEncrypted),
          externalSystemId: connection.externalSystemId ?? undefined
        },
        since,
        until,
        { siteTimeZone }
      );
      const inserted = await this.storeReadings(siteId, connection.vendor, readings, {
        since,
        replacesWholeDays: connector.replacesWholeDays === true,
        firstImport: connection.lastSyncAt === null,
        timeZone: siteTimeZone
      });

      // Only the connection this sync read: the owner may have switched
      // inverters meanwhile, and the new one still needs its backfill.
      await this.prisma.inverterConnection.updateMany({
        where: { siteId, vendor: connection.vendor, externalSystemId: connection.externalSystemId },
        data: { status: "active", lastSyncAt: until, lastError: null }
      });
      return { inserted };
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown sync error";
      await this.prisma.inverterConnection.updateMany({
        where: { siteId, vendor: connection.vendor, externalSystemId: connection.externalSystemId },
        data: { status: "error", lastError: message }
      });
      throw new BadRequestException(`Telemetry sync failed: ${message}`);
    }
  }

  /**
   * Once per local day: the produced and sold energy of the full days since the
   * last stored one, or of the past year. Called by the scheduler only, so
   * connecting and manual syncs stay quick.
   */
  async syncDailyExports(siteId: string, now: Date = new Date()): Promise<{ stored: number }> {
    const connection = await this.prisma.inverterConnection.findUnique({ where: { siteId } });
    if (!connection || connection.status === "disconnected") return { stored: 0 };
    const connector = this.connectorFactory.forVendor(connection.vendor as InverterVendorId);
    if (!connector.fetchDailyExports) return { stored: 0 };
    const today = localDayOf(now, await this.siteTimeZone(siteId));
    if (connection.exportCheckedAt && connection.exportCheckedAt >= today.start) return { stored: 0 };

    // Only the connection this call reads; the owner may switch inverters meanwhile.
    const same = { siteId, vendor: connection.vendor, externalSystemId: connection.externalSystemId };
    // Marked before the call: a failing vendor is asked again tomorrow, not every 15 minutes.
    await this.prisma.inverterConnection.updateMany({ where: same, data: { exportCheckedAt: now } });

    const latest = await this.prisma.siteDayExport.findFirst({
      where: { siteId, source: connection.vendor },
      orderBy: { date: "desc" },
      select: { date: true }
    });
    const oldest = shiftLocalDate(today.date, -EXPORT_BACKFILL_DAYS);
    const resume = latest ? shiftLocalDate(latest.date.toISOString().slice(0, 10), -EXPORT_OVERLAP_DAYS) : oldest;
    const days = await connector.fetchDailyExports(
      { apiKey: decryptCredential(connection.apiKeyEncrypted), externalSystemId: connection.externalSystemId ?? undefined },
      resume > oldest ? resume : oldest,
      shiftLocalDate(today.date, -1)
    );
    if (days.length === 0) return { stored: 0 };

    return this.prisma.$transaction(async (tx) => {
      // Locks the connection row, so a switch waits and then clears these days.
      const current = await tx.inverterConnection.updateMany({ where: same, data: { exportCheckedAt: now } });
      if (current.count === 0) return { stored: 0 };
      const rows = days.map((d) => ({
        siteId, source: connection.vendor, date: new Date(d.date), producedWh: d.producedWh, exportedWh: d.exportedWh
      }));
      await tx.siteDayExport.deleteMany({ where: { siteId, source: connection.vendor, date: { in: rows.map((r) => r.date) } } });
      const { count } = await tx.siteDayExport.createMany({ data: rows, skipDuplicates: true });
      return { stored: count };
    });
  }

  /** Write a vendor's answer over its own stored rows; other vendors' rows are never touched. */
  private async storeReadings(
    siteId: string,
    source: InverterVendorId,
    fetched: IntervalReading[],
    options: { since: Date; replacesWholeDays: boolean; firstImport: boolean; timeZone: string }
  ): Promise<number> {
    if (fetched.length === 0) return 0;
    return this.prisma.$transaction(async (tx) => {
      // One writer per site: a manual sync can overlap the scheduled one.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`telemetry:${siteId}`}))`;
      const stored = await tx.telemetryReading.findMany({
        where: { siteId, source, timestamp: { gte: options.since } },
        orderBy: { timestamp: "asc" },
        select: { id: true, timestamp: true, productionWh: true, intervalMinutes: true }
      });
      const { deleteIds, create, keptDays } = readingChanges({ stored, fetched, ...options });
      if (keptDays.length > 0) {
        this.logger.warn(`Site ${siteId}: ${source} answered less than is stored; kept days from ${keptDays.map((d) => d.toISOString()).join(", ")}`);
      }
      if (deleteIds.length > 0) await tx.telemetryReading.deleteMany({ where: { id: { in: deleteIds } } });
      const created = await tx.telemetryReading.createMany({
        data: create.map((r) => ({
          siteId,
          source,
          timestamp: r.timestamp,
          productionWh: r.productionWh,
          intervalMinutes: r.intervalMinutes
        })),
        skipDuplicates: true
      });
      return created.count;
    });
  }

  async getReadings(siteId: string, requesterId: string | undefined, hours: number) {
    await this.sitesService.findOne(siteId, requesterId);
    const clamped = Math.min(Math.max(hours, 1), 24 * BACKFILL_DAYS);
    const since = new Date(Date.now() - clamped * 60 * 60 * 1000);
    // One inverter's readings: the connected one's, or the last imported one's after a disconnect.
    const connection = await this.prisma.inverterConnection.findUnique({ where: { siteId }, select: { vendor: true } });
    const source = connection?.vendor ?? (await this.prisma.telemetryReading.findFirst({
      where: { siteId },
      orderBy: { createdAt: "desc" },
      select: { source: true }
    }))?.source;
    const readings = await this.prisma.telemetryReading.findMany({
      where: { siteId, source, timestamp: { gte: since } },
      orderBy: { timestamp: "asc" },
      select: { timestamp: true, productionWh: true, intervalMinutes: true, source: true }
    });
    return readings.map((r) => ({
      timestamp: r.timestamp.toISOString(),
      productionWh: r.productionWh,
      intervalMinutes: r.intervalMinutes,
      source: r.source
    }));
  }

  /**
   * Compact summary consumed by the dashboard aggregate. No ownership
   * check here — callers (dashboard query service) already gate access.
   */
  async getSummary(siteId: string): Promise<TelemetrySummary> {
    const connection = await this.prisma.inverterConnection.findUnique({ where: { siteId } });
    if (!connection) {
      return {
        connected: false,
        vendor: null,
        status: null,
        lastReadingAt: null,
        last24hKwh: null,
        stale: false
      };
    }

    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [latest, sum] = await Promise.all([
      this.prisma.telemetryReading.findFirst({
        where: { siteId, source: connection.vendor },
        orderBy: { timestamp: "desc" },
        select: { timestamp: true, intervalMinutes: true }
      }),
      this.prisma.telemetryReading.aggregate({
        where: { siteId, source: connection.vendor, timestamp: { gte: dayAgo } },
        _sum: { productionWh: true }
      })
    ]);

    // A reading is stored under its interval's start; it was taken at the end. A
    // logger that uploads once a day sends one reading that starts at midnight.
    // Before the connection's first successful sync the rows are a previous inverter's.
    const lastReadingAt = latest && connection.lastSyncAt
      ? new Date(Math.min(latest.timestamp.getTime() + latest.intervalMinutes * 60_000, Date.now()))
      : null;
    return {
      connected: connection.status === "active",
      vendor: connection.vendor as InverterVendorId,
      status: connection.status as ConnectionView["status"],
      lastReadingAt: lastReadingAt ? lastReadingAt.toISOString() : null,
      last24hKwh:
        sum._sum.productionWh !== null
          ? Math.round((sum._sum.productionWh / 1000) * 100) / 100
          : null,
      stale: lastReadingAt
        ? Date.now() - lastReadingAt.getTime() > 2 * 60 * 60 * 1000
        : false
    };
  }

  /** All connections eligible for the periodic sync. */
  async findSyncableSiteIds(): Promise<string[]> {
    const rows = await this.prisma.inverterConnection.findMany({
      where: { status: { in: ["active", "error", "pending"] } },
      select: { siteId: true }
    });
    return rows.map((r) => r.siteId);
  }

  private async siteTimeZone(siteId: string): Promise<string> {
    const site = await this.prisma.site.findUnique({ where: { id: siteId }, select: { timezone: true } });
    if (!site) throw new NotFoundException(`Site ${siteId} not found`);
    return site.timezone;
  }

  private toView(record: {
    siteId: string;
    vendor: string;
    externalSystemId: string | null;
    status: string;
    lastSyncAt: Date | null;
    lastError: string | null;
    createdAt: Date;
  }): ConnectionView {
    return {
      siteId: record.siteId,
      vendor: record.vendor as InverterVendorId,
      externalSystemId: record.externalSystemId,
      status: record.status as ConnectionView["status"],
      lastSyncAt: record.lastSyncAt ? record.lastSyncAt.toISOString() : null,
      lastError: record.lastError,
      createdAt: record.createdAt.toISOString()
    };
  }
}
