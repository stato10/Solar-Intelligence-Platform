import { Injectable, Logger } from "@nestjs/common";
import { lastCompleteLocalDay } from "../dashboard/loss-period";
import { LossPeriodService, type LossPeriodSystem } from "../dashboard/loss-period.service";
import { SitesService } from "../domain/sites/sites.service";
import { SolarSystemsService } from "../domain/solar-systems/solar-systems.service";
import { TariffsService } from "../domain/tariffs/tariffs.service";
import { assessProduction, type ProductionDrop } from "../engine/production-alert.engine";
import { CALIBRATION_WINDOW_DAYS, RECENT_WINDOW_DAYS, SEASON_HISTORY_DAYS, type LossDay } from "../engine/recurring-fault.engine";
import { PrismaService, type InverterVendor } from "../prisma/prisma.service";
import { formatSiteTime, shiftLocalDate, startOfLocalDay } from "../telemetry/connectors/site-time";
import { coversDaylight } from "./production-gap";
import { SelfUseService } from "../self-use/self-use.service";
import { isoDate, toProductionAlertView, type ProductionMonitoringView } from "./production-alert.view";

/** Days filled in for a site: the calibration window plus the judged days. Older rows only show the season. */
const HISTORY_DAYS = CALIBRATION_WINDOW_DAYS + RECENT_WINDOW_DAYS;
/** Per site and run (15 minutes). */
const BACKFILL_DAYS_PER_RUN = 10;
/** All sites together: half the CAMS budget (400 requests a day) stays for the dashboard. */
const BACKFILL_DAYS_PER_DATE = 200;
const MAX_WEATHER_FAILURES = 3;
/** The dashboard's system losses (DashboardQueryService), so both use one baseline. */
const SYSTEM_LOSS_PERCENT = 14;

interface MonitoredSite {
  siteId: string;
  timezone: string;
  latitude: number;
  longitude: number;
  vendor: InverterVendor;
  system: LossPeriodSystem;
  modelKey: string;
}

const dbDate = (date: string) => new Date(`${date}T00:00:00Z`);

/**
 * Stores each measured day's performance and keeps the site's production
 * alert up to date (ADR-0014). `evaluateSite` is for the scheduler;
 * `getMonitoring` and `getSummary` only read.
 */
@Injectable()
export class SitePerformanceService {
  private readonly logger = new Logger(SitePerformanceService.name);
  /** Per site: today's days still to fill. Rebuilt after a restart. */
  private readonly backfills = new Map<string, { key: string; queue: string[]; weatherFailures: number }>();
  private backfillBudget = { date: "", left: 0 };

  constructor(
    private readonly prisma: PrismaService,
    private readonly lossPeriods: LossPeriodService,
    private readonly sites: SitesService,
    private readonly solarSystems: SolarSystemsService,
    private readonly tariffs: TariffsService,
    private readonly selfUse: SelfUseService
  ) {}

  /** Sites with a live inverter. The mock vendor is never a measurement. */
  async findMonitoredSiteIds(): Promise<string[]> {
    const rows = await this.prisma.inverterConnection.findMany({
      where: { status: "active", vendor: { not: "mock" } },
      select: { siteId: true }
    });
    return rows.map((r) => r.siteId);
  }

  async getMonitoring(siteId: string, requesterId: string): Promise<ProductionMonitoringView> {
    await this.sites.findOne(siteId, requesterId);
    return this.getSummary(siteId);
  }

  /** No ownership check here: the dashboard query service gates access first. */
  async getSummary(siteId: string): Promise<ProductionMonitoringView> {
    const connection = await this.prisma.inverterConnection.findUnique({ where: { siteId }, select: { vendor: true } });
    if (!connection || connection.vendor === "mock") {
      return { siteId, status: "not_connected", lastMeasuredDate: null, measuredDays: 0, alert: null };
    }
    const [days, alert, tariffs] = await Promise.all([
      this.prisma.siteDayPerformance.aggregate({ where: { siteId }, _count: true, _max: { date: true } }),
      this.prisma.productionAlert.findUnique({ where: { openKey: siteId } }),
      this.tariffs.findAll({ siteId })
    ]);
    const tariff = tariffs.items[0];
    const camsDays = alert
      ? await this.prisma.siteDayPerformance.count({
          where: { siteId, irradianceSource: "cams", date: { gte: alert.since, lte: alert.lastDate } }
        })
      : 0;
    let status: ProductionMonitoringView["status"] = "active";
    if (!days._max.date) status = "waiting_for_data";
    else if (!alert) status = await this.statusWithoutAlert(siteId, days._max.date);
    return {
      siteId,
      status,
      lastMeasuredDate: days._max.date ? isoDate(days._max.date) : null,
      measuredDays: days._count,
      alert: alert
        ? toProductionAlertView(
            { ...alert, irradianceSource: camsDays > 0 ? "cams" : "open_meteo" },
            tariff
              ? {
                  currency: tariff.currency,
                  importRate: tariff.selfConsumptionRate,
                  exportRate: tariff.exportRate,
                  ...(await this.selfUse.forSite(siteId, tariff.selfUsePercent))
                }
              : null
          )
        : null
    };
  }

  /** What can be said about a site that has measured days and no open alert. */
  private async statusWithoutAlert(siteId: string, lastDay: Date): Promise<"learning" | "checking" | "active"> {
    const rows = await this.prisma.siteDayPerformance.findMany({
      where: { siteId, date: { gte: dbDate(shiftLocalDate(isoDate(lastDay), -SEASON_HISTORY_DAYS)) } },
      orderBy: { date: "asc" }
    });
    // Days computed for earlier system details do not count.
    const { modelKey } = rows[rows.length - 1] ?? {};
    const { status } = assessProduction(rows.filter((r) => r.modelKey === modelKey).map(toLossDay));
    return status === "learning" || status === "checking" ? status : "active";
  }

  /** Record yesterday (again, in case of late uploads), fill missing days, then update the alert. */
  async evaluateSite(siteId: string, now: Date = new Date()): Promise<void> {
    const site = await this.loadSite(siteId);
    if (!site) return;
    const yesterday = lastCompleteLocalDay(now, site.timezone).date;
    await this.recordDay(site, yesterday);
    await this.backfill(site, yesterday);
    await this.updateAlert(site, yesterday);
  }

  private async loadSite(siteId: string): Promise<MonitoredSite | null> {
    const [site, systems] = await Promise.all([
      this.prisma.site.findUnique({
        where: { id: siteId },
        select: {
          latitude: true,
          longitude: true,
          timezone: true,
          inverterConnection: { select: { vendor: true, externalSystemId: true } }
        }
      }),
      this.solarSystems.findAll({ siteId })
    ]);
    // The dashboard uses the first system too (TECH_DEBT X14).
    const first = systems.items[0];
    if (!site?.inverterConnection || !first) return null;
    const system = {
      systemSizeKw: first.systemSizeKw,
      lossPercent: SYSTEM_LOSS_PERCENT,
      tilt: first.tilt,
      azimuth: first.azimuth
    };
    const { vendor, externalSystemId } = site.inverterConnection;
    const modelKey = JSON.stringify([
      site.latitude, site.longitude, site.timezone, system.systemSizeKw, system.lossPercent, system.tilt, system.azimuth, vendor, externalSystemId
    ]);
    return {
      siteId, timezone: site.timezone, latitude: site.latitude, longitude: site.longitude, vendor, system, modelKey
    };
  }

  /** Store the day's performance. "no_weather" may succeed later; "unmeasured" is final for these readings. */
  private async recordDay(site: MonitoredSite, date: string): Promise<"stored" | "unmeasured" | "no_weather"> {
    const { siteId, timezone, vendor, modelKey } = site;
    const where = { siteId_date: { siteId, date: dbDate(date) } };
    const start = startOfLocalDay(date, timezone);
    const end = startOfLocalDay(shiftLocalDate(date, 1), timezone);
    const readings = await this.prisma.telemetryReading.findMany({
      where: { siteId, source: vendor, timestamp: { gte: start, lt: end } },
      select: { timestamp: true, productionWh: true, intervalMinutes: true }
    });
    if (!coversDaylight(readings, { date, start, end }, site.latitude, site.longitude)) {
      await this.prisma.siteDayPerformance.deleteMany({ where: { siteId, date: dbDate(date) } });
      return "unmeasured";
    }

    const stored = await this.prisma.siteDayPerformance.findUnique({ where });
    if (stored && stored.modelKey === modelKey && !stored.provisional) {
      // The day's weather is final, so only late readings can change it.
      const actualKwh = Math.round(readings.reduce((sum, r) => sum + r.productionWh, 0)) / 1000;
      if (actualKwh !== stored.actualKwh) await this.prisma.siteDayPerformance.update({ where, data: { actualKwh } });
      return "stored";
    }

    // `end` is the first moment `date` is the last complete day.
    const period = await this.lossPeriods.forSite(siteId, site.system, end);
    if (!period) return "no_weather";
    const values = {
      actualKwh: period.actualKwh,
      weatherAdjustedKwh: period.weatherAdjustedKwh,
      cloudCoverPercent: period.weather.cloudCoverPercent,
      irradianceSource: period.weather.irradianceSource ?? "open_meteo",
      provisional: period.weather.provisional === true,
      modelKey
    };
    await this.prisma.siteDayPerformance.upsert({
      where,
      create: { siteId, date: dbDate(date), ...values },
      update: values
    });
    return "stored";
  }

  /**
   * Fill days that have readings but no final row: a new connection, an
   * outage of ours, a changed system, or irradiance that was provisional. A
   * few days per run, newest first, so one site neither blocks the others nor
   * floods the weather provider.
   */
  private async backfill(site: MonitoredSite, yesterday: string): Promise<void> {
    const runKey = `${yesterday}|${site.modelKey}`;
    let run = this.backfills.get(site.siteId);
    if (run?.key !== runKey) {
      run = { key: runKey, queue: await this.missingDays(site, yesterday), weatherFailures: 0 };
      this.backfills.set(site.siteId, run);
    }
    for (let i = 0; i < BACKFILL_DAYS_PER_RUN && run.queue.length > 0; i += 1) {
      if (!this.takeBackfillBudget(yesterday)) return;
      const result = await this.recordDay(site, run.queue[0]);
      // No weather was asked for, so patchy loggers must not use up the other sites' share.
      if (result === "unmeasured") this.backfillBudget.left += 1;
      if (result === "no_weather") {
        run.weatherFailures += 1;
        // The host is probably down: try this day again next run, a few times.
        if (run.weatherFailures < MAX_WEATHER_FAILURES) return;
      }
      run.weatherFailures = 0;
      run.queue.shift();
    }
  }

  private async missingDays(site: MonitoredSite, yesterday: string): Promise<string[]> {
    const { siteId, timezone, vendor, modelKey } = site;
    const from = shiftLocalDate(yesterday, -HISTORY_DAYS);
    const [readings, final] = await Promise.all([
      this.prisma.telemetryReading.findMany({
        where: {
          siteId,
          source: vendor,
          timestamp: { gte: startOfLocalDay(from, timezone), lt: startOfLocalDay(yesterday, timezone) }
        },
        select: { timestamp: true }
      }),
      this.prisma.siteDayPerformance.findMany({
        where: { siteId, modelKey, provisional: false, date: { gte: dbDate(from) } },
        select: { date: true }
      })
    ]);
    const done = new Set(final.map((d) => isoDate(d.date)));
    const measured = new Set(readings.map((r) => formatSiteTime(r.timestamp, timezone).slice(0, 10)));
    return [...measured].filter((date) => !done.has(date)).sort().reverse();
  }

  /** One day of the shared daily allowance, or false when it is used up. */
  private takeBackfillBudget(date: string): boolean {
    if (this.backfillBudget.date < date) this.backfillBudget = { date, left: BACKFILL_DAYS_PER_DATE };
    if (this.backfillBudget.left <= 0) return false;
    this.backfillBudget.left -= 1;
    return true;
  }

  private async updateAlert(site: MonitoredSite, yesterday: string): Promise<void> {
    const { siteId, modelKey } = site;
    let open = await this.prisma.productionAlert.findUnique({ where: { openKey: siteId } });
    if (open && open.modelKey !== modelKey) {
      // The system's details changed, so the old expectation no longer applies.
      await this.resolve(open.id);
      open = null;
    }
    // The normal level was calibrated on the last complete day when the alert opened.
    const openedFor = open ? shiftLocalDate(formatSiteTime(open.createdAt, site.timezone).slice(0, 10), -1) : yesterday;
    const referenceDate = openedFor < yesterday ? openedFor : yesterday;
    const rows = await this.prisma.siteDayPerformance.findMany({
      where: { siteId, modelKey, date: { gte: dbDate(shiftLocalDate(referenceDate, -SEASON_HISTORY_DAYS)) } },
      orderBy: { date: "asc" }
    });
    const assessment = assessProduction(
      rows.map(toLossDay),
      open ? { reference: open.referenceLevel, referenceDate, openKind: open.kind } : {}
    );
    if (assessment.status === "unknown" || assessment.status === "checking") return;
    // "learning" ends the alert of a new site that was off and runs again.
    if (assessment.status === "normal" || assessment.status === "learning") {
      if (open) await this.resolve(open.id);
      return;
    }
    const values = toRow(assessment.drop);
    if (open) {
      await this.prisma.productionAlert.update({
        where: { id: open.id },
        data: {
          ...values,
          // One ongoing problem keeps its first day as the evidence window moves on.
          since: open.since < values.since ? open.since : values.since
        }
      });
      return;
    }
    try {
      await this.prisma.productionAlert.create({
        data: { siteId, openKey: siteId, modelKey, referenceLevel: assessment.referenceLevel, ...values }
      });
      this.logger.log(`Production alert opened for site ${siteId}: ${assessment.drop.kind}`);
    } catch (error) {
      // Another replica opened it first; the next run updates it.
      if ((error as { code?: unknown } | null)?.code === "P2002") return;
      throw error;
    }
  }

  private async resolve(id: string): Promise<void> {
    await this.prisma.productionAlert.update({ where: { id }, data: { openKey: null, resolvedAt: new Date() } });
  }
}

function toLossDay(row: { date: Date; actualKwh: number; weatherAdjustedKwh: number; cloudCoverPercent: number }): LossDay {
  return {
    date: isoDate(row.date),
    actualKwh: row.actualKwh,
    baselineKwh: row.weatherAdjustedKwh,
    cloudCoverPercent: row.cloudCoverPercent
  };
}

function toRow(drop: ProductionDrop) {
  return { ...drop, since: dbDate(drop.since), lastDate: dbDate(drop.lastDate) };
}
