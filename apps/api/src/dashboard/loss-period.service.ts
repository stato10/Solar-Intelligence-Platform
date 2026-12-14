import { Inject, Injectable, Logger } from "@nestjs/common";
import { describeError } from "../common/describe-error";
import { DaylightWeatherSummary, summarizeDaylightWeather } from "../data-ingestion/period-weather";
import { PERIOD_WEATHER_PROVIDER_TOKEN } from "../integrations/providers/common/provider.tokens";
import type { PeriodWeatherProvider } from "../integrations/providers/contracts/period-weather-provider.interface";
import { PrismaService } from "../prisma/prisma.service";
import { lastCompleteLocalDay, LossPeriod, measuredDayKwh } from "./loss-period";

/** Past-day weather does not change, so it is cached per site and day. */
const WEATHER_CACHE_LIMIT = 500;
/** Keep the dashboard responsive when the weather host is slow. */
const PERIOD_WEATHER_TIMEOUT_MS = 4000;

/**
 * Builds the measured day for the loss split (ADR-0011): yesterday's
 * telemetry total and that day's observed weather. Server-loaded only; call
 * it for an owner-verified site. Returns null whenever the day cannot be
 * trusted, and the dashboard then behaves as before.
 */
@Injectable()
export class LossPeriodService {
  private readonly logger = new Logger(LossPeriodService.name);
  private readonly weatherCache = new Map<string, DaylightWeatherSummary | null>();

  constructor(
    private readonly prisma: PrismaService,
    @Inject(PERIOD_WEATHER_PROVIDER_TOKEN) private readonly periodWeather: PeriodWeatherProvider
  ) {}

  async forSite(siteId: string, now: Date = new Date()): Promise<LossPeriod | null> {
    const site = await this.prisma.site.findUnique({
      where: { id: siteId },
      select: {
        latitude: true,
        longitude: true,
        timezone: true,
        inverterConnection: { select: { status: true, vendor: true, lastSyncAt: true } }
      }
    });
    const connection = site?.inverterConnection;
    // The mock vendor simulates production; it is never a measurement.
    if (!site || !connection || connection.status !== "active" || connection.vendor === "mock") return null;

    const day = lastCompleteLocalDay(now, site.timezone);
    if (!connection.lastSyncAt || connection.lastSyncAt < day.end) return null;

    const weather = await this.dayWeather(siteId, site, day.date);
    if (!weather) return null;

    const totals = await this.prisma.telemetryReading.aggregate({
      where: { siteId, timestamp: { gte: day.start, lt: day.end } },
      _sum: { productionWh: true, intervalMinutes: true }
    });
    const actualKwh = measuredDayKwh({
      day,
      lastSyncAt: connection.lastSyncAt,
      totalWh: totals._sum.productionWh,
      coveredMinutes: totals._sum.intervalMinutes,
      daylightHours: weather.daylightHours
    });
    return actualKwh === null ? null : { date: day.date, actualKwh, weather };
  }

  private async dayWeather(
    siteId: string,
    site: { latitude: number; longitude: number; timezone: string },
    date: string
  ): Promise<DaylightWeatherSummary | null> {
    const key = `${siteId}:${date}:${site.latitude}:${site.longitude}`;
    if (this.weatherCache.has(key)) return this.weatherCache.get(key) ?? null;
    try {
      const hours = await this.periodWeather.getDay(
        { latitude: site.latitude, longitude: site.longitude, date, timezone: site.timezone },
        { timeoutMs: PERIOD_WEATHER_TIMEOUT_MS }
      );
      const summary = summarizeDaylightWeather(hours);
      if (this.weatherCache.size >= WEATHER_CACHE_LIMIT) {
        this.weatherCache.delete(this.weatherCache.keys().next().value as string);
      }
      // Only a complete answer is cached; an incomplete day may be filled in later.
      if (summary) this.weatherCache.set(key, summary);
      return summary;
    } catch (error) {
      // No period weather: no measured day, the split stays unavailable.
      this.logger.warn(`Period weather unavailable for site ${siteId}: ${describeError(error)}`);
      return null;
    }
  }
}
