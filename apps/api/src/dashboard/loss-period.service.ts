import { Inject, Injectable, Logger } from "@nestjs/common";
import { describeError } from "../common/describe-error";
import { DaylightWeatherSummary, summarizeDaylightWeather, weatherAdjustedDayKwh } from "../data-ingestion/period-weather";
import { isValidPlane } from "../integrations/providers/common/panel-orientation";
import { PERIOD_WEATHER_PROVIDER_TOKEN } from "../integrations/providers/common/provider.tokens";
import type { PeriodWeatherProvider } from "../integrations/providers/contracts/period-weather-provider.interface";
import { PrismaService } from "../prisma/prisma.service";
import { lastCompleteLocalDay, LossPeriod, measuredDayKwh } from "./loss-period";

/** Past-day weather does not change, so it is cached per site and day. */
const WEATHER_CACHE_LIMIT = 500;
/** Keep the dashboard responsive when the weather host is slow. */
const PERIOD_WEATHER_TIMEOUT_MS = 4000;

/**
 * The system model the dashboard's typical-day expectation was computed with
 * (server-built from the site's system). The weather-adjusted baseline must
 * use the same one, or the split would blame the model difference on the
 * weather or the panels.
 */
export interface LossPeriodSystem {
  systemSizeKw: number;
  lossPercent: number;
  tilt?: number;
  azimuth?: number;
}

/**
 * Builds the measured day for the loss split (ADR-0011): yesterday's
 * telemetry total, that day's observed weather and what the system should
 * have produced under it. Server-loaded only; call it for an owner-verified
 * site. Returns null whenever the day cannot be trusted, and the dashboard
 * then behaves as before.
 */
@Injectable()
export class LossPeriodService {
  private readonly logger = new Logger(LossPeriodService.name);
  private readonly weatherCache = new Map<string, DaylightWeatherSummary | null>();

  constructor(
    private readonly prisma: PrismaService,
    @Inject(PERIOD_WEATHER_PROVIDER_TOKEN) private readonly periodWeather: PeriodWeatherProvider
  ) {}

  async forSite(siteId: string, system: LossPeriodSystem, now: Date = new Date()): Promise<LossPeriod | null> {
    // Plane irradiance needs a valid panel orientation.
    if (!isValidPlane(system.tilt, system.azimuth)) return null;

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

    const plane = { tilt: system.tilt as number, azimuth: system.azimuth as number };
    const weather = await this.dayWeather(siteId, site, plane, day.date);
    if (!weather) return null;
    const weatherAdjustedKwh = weatherAdjustedDayKwh({
      systemSizeKw: system.systemSizeKw,
      lossPercent: system.lossPercent,
      effectiveIrradiationKwhM2: weather.effectiveIrradiationKwhM2
    });
    if (weatherAdjustedKwh === null) return null;

    const totals = await this.prisma.telemetryReading.aggregate({
      // This inverter's readings only: a site may still hold those of an earlier or simulated one.
      where: { siteId, source: connection.vendor, timestamp: { gte: day.start, lt: day.end } },
      _sum: { productionWh: true, intervalMinutes: true }
    });
    const actualKwh = measuredDayKwh({
      day,
      lastSyncAt: connection.lastSyncAt,
      totalWh: totals._sum.productionWh,
      coveredMinutes: totals._sum.intervalMinutes,
      daylightHours: weather.daylightHours
    });
    return actualKwh === null ? null : { date: day.date, actualKwh, weather, weatherAdjustedKwh };
  }

  private async dayWeather(
    siteId: string,
    site: { latitude: number; longitude: number; timezone: string },
    plane: { tilt: number; azimuth: number },
    date: string
  ): Promise<DaylightWeatherSummary | null> {
    const key = `${siteId}:${date}:${site.latitude}:${site.longitude}:${plane.tilt}:${plane.azimuth}`;
    if (this.weatherCache.has(key)) return this.weatherCache.get(key) ?? null;
    try {
      const hours = await this.periodWeather.getDay(
        { latitude: site.latitude, longitude: site.longitude, date, timezone: site.timezone, ...plane },
        { timeoutMs: PERIOD_WEATHER_TIMEOUT_MS }
      );
      const summary = summarizeDaylightWeather(hours);
      if (this.weatherCache.size >= WEATHER_CACHE_LIMIT) {
        this.weatherCache.delete(this.weatherCache.keys().next().value as string);
      }
      // Only a complete, final answer is cached; an incomplete or provisional
      // day (a CAMS job still queued, ADR-0013) may be improved later.
      if (summary && summary.effectiveIrradiationKwhM2 !== null && !summary.provisional) {
        this.weatherCache.set(key, summary);
      }
      return summary;
    } catch (error) {
      // No period weather: no measured day, the split stays unavailable.
      this.logger.warn(`Period weather unavailable for site ${siteId}: ${describeError(error)}`);
      return null;
    }
  }
}
