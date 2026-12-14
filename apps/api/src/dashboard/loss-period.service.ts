import { Injectable, Logger } from "@nestjs/common";
import { summarizeDaylightWeather } from "../data-ingestion/period-weather";
import { OpenMeteoPeriodWeatherProvider } from "../integrations/providers/adapters/open-meteo-period-weather.provider";
import { PrismaService } from "../prisma/prisma.service";
import { lastCompleteLocalDay, LossPeriod, measuredDayKwh } from "./loss-period";

/**
 * Builds the measured day for the loss split (ADR-0011): yesterday's
 * telemetry total and that day's observed weather. Server-loaded only; call
 * it for an owner-verified site.
 */
@Injectable()
export class LossPeriodService {
  private readonly logger = new Logger(LossPeriodService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly periodWeather: OpenMeteoPeriodWeatherProvider
  ) {}

  async forSite(siteId: string, now: Date = new Date()): Promise<LossPeriod | null> {
    const site = await this.prisma.site.findUnique({
      where: { id: siteId },
      select: {
        latitude: true,
        longitude: true,
        timezone: true,
        inverterConnection: { select: { status: true, lastSyncAt: true } }
      }
    });
    const connection = site?.inverterConnection;
    if (!site || !connection || connection.status !== "active") return null;

    const day = lastCompleteLocalDay(now, site.timezone);
    const totals = await this.prisma.telemetryReading.aggregate({
      where: { siteId, timestamp: { gte: day.start, lt: day.end } },
      _sum: { productionWh: true },
      _count: { _all: true }
    });
    const actualKwh = measuredDayKwh({
      day,
      lastSyncAt: connection.lastSyncAt,
      readingCount: totals._count._all,
      totalWh: totals._sum.productionWh
    });
    if (actualKwh === null) return null;

    let weather: LossPeriod["weather"] = null;
    try {
      const hours = await this.periodWeather.getDay({
        latitude: site.latitude,
        longitude: site.longitude,
        date: day.date,
        timezone: site.timezone
      });
      weather = summarizeDaylightWeather(hours);
    } catch (error) {
      // No period weather: the split reports weather_defaulted.
      this.logger.warn(`Period weather unavailable for site ${siteId}: ${error instanceof Error ? error.message : "unknown"}`);
    }
    return { date: day.date, actualKwh, weather };
  }
}
