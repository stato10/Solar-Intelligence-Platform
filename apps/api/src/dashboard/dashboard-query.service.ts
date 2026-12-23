import { ConflictException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { describeError } from "../common/describe-error";
import { SitesService } from "../domain/sites/sites.service";
import { SolarSystemsService } from "../domain/solar-systems/solar-systems.service";
import { TariffsService } from "../domain/tariffs/tariffs.service";
import { SitePerformanceService } from "../performance/site-performance.service";
import { SelfUseService } from "../self-use/self-use.service";
import { TelemetryService } from "../telemetry/telemetry.service";
import { DashboardService } from "./dashboard.service";
import { AggregateDashboardRequestDto } from "./dto/aggregate-dashboard.dto";

@Injectable()
export class DashboardQueryService {
  private readonly logger = new Logger(DashboardQueryService.name);

  constructor(
    private readonly dashboardService: DashboardService,
    private readonly sitesService: SitesService,
    private readonly solarSystemsService: SolarSystemsService,
    private readonly tariffsService: TariffsService,
    private readonly telemetryService: TelemetryService,
    private readonly performanceService: SitePerformanceService,
    private readonly selfUse: SelfUseService
  ) {}

  /**
   * Fetches the full site data from DB (Site, SolarSystem, Tariff)
   * constructs the aggregation payload, and returns the dashboard data.
   * Passes solar system metadata (size, tilt, azimuth) so the ingestion
   * layer can use them for PVGIS accuracy.
   */
  async aggregateBySiteId(siteId: string, correlationId?: string, requesterId?: string) {
    // When a requester is provided (JWT-guarded route), site ownership is
    // enforced — a foreign siteId 404s without leaking existence.
    const site = await this.sitesService.findOne(siteId, requesterId);
    if (!site) {
      throw new NotFoundException(`Site ${siteId} not found`);
    }

    const { items: systems } = await this.solarSystemsService.findAll({ siteId });
    const system = systems.length > 0 ? systems[0] : null;
    
    // 409, not 404: the site exists and is the caller's, it is just not set
    // up yet. The web shows "add your system" instead of falling back to the
    // anonymous demo dashboard (TECH_DEBT X20).
    if (!system) {
      throw new ConflictException("No solar system configured for this site");
    }

    const { items: tariffs } = await this.tariffsService.findAll({ siteId });
    const tariff = tariffs.length > 0 ? tariffs[0] : null;

    // Use canonical lat/lng from database Site record — NEVER from raw input
    const payload: AggregateDashboardRequestDto = {
      siteId: site.id,
      latitude: site.latitude,
      longitude: site.longitude,
      systemSizeKw: system.systemSizeKw,
      lossPercent: 14, // standard default
      tilt: system.tilt,
      azimuth: system.azimuth,
      timezone: site.timezone,
      generatedAt: new Date().toISOString()
    };

    if (tariff) {
      payload.tariff = {
        currency: tariff.currency,
        importRate: tariff.selfConsumptionRate,
        exportRate: tariff.exportRate
      };
    }

    const selfUse = await this.selfUse.forSite(siteId, tariff?.selfUsePercent ?? null);

    // The summaries and the modeled aggregate are independent — run them in
    // parallel. Their failures must never break the dashboard. They stay out
    // of the cached snapshot, so an alert shows as soon as it opens.
    const [dashboardData, telemetry, productionMonitoring] = await Promise.all([
      this.dashboardService.aggregate(payload, correlationId, {
        persistence: "site",
        lastCleaningDate: system.lastCleaningDate,
        systemUpdatedAt: system.updatedAt,
        selfUse
      }),
      this.telemetryService.getSummary(siteId).catch(() => null),
      this.performanceService.getSummary(siteId).catch((error: unknown) => {
        this.logger.warn(`Production monitoring unavailable for site ${siteId}: ${describeError(error)}`);
        return null;
      })
    ]);
    return {
      ...dashboardData,
      siteName: site.siteName,
      ...(telemetry ? { telemetry } : {}),
      ...(productionMonitoring ? { productionMonitoring } : {})
    };
  }
}
