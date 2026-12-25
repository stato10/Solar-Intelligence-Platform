import { selfUseBasis, type SelfUse } from "../engine/loss.engine";
import { Injectable, Logger } from "@nestjs/common";
import { daytimeTemperature } from "../data-ingestion/daytime-temperature";
import { daysSinceCleaning } from "./days-since-cleaning";
import { EngineClientService } from "../integrations/engine/engine-client.service";
import { AirQualityIngestionService } from "../data-ingestion/air-quality-ingestion.service";
import { FreshnessPolicyService } from "../data-ingestion/freshness-policy.service";
import { SnapshotWriterService } from "../data-ingestion/snapshot-writer.service";
import { describeError } from "../common/describe-error";
import type { LossPeriod } from "./loss-period";
import { LossPeriodService, type LossPeriodSystem } from "./loss-period.service";
import { WeatherIngestionService, weatherSourceOf } from "../data-ingestion/weather-ingestion.service";
import { isModelledExpectation, SolarIngestionService } from "../data-ingestion/solar-ingestion.service";
import {
  IntelligenceEvaluatorService,
  IntelligenceInput
} from "../intelligence";
import { AggregateDashboardRequestDto } from "./dto/aggregate-dashboard.dto";

/**
 * How an aggregate call may touch persisted site data.
 *
 * - `"none"` (default): stateless. Never reads or writes snapshots/summaries.
 *   Required for any caller whose `siteId` comes from an untrusted request
 *   body (e.g. the anonymous demo endpoint) — otherwise a caller could read
 *   another tenant's cached aggregate or overwrite it with forged inputs.
 * - `"site"`: the caller has already verified the site exists and that the
 *   requester owns it, and built the payload from persisted records.
 */
export type AggregatePersistence = "none" | "site";

export interface AggregateOptions {
  persistence?: AggregatePersistence;
  /** Server-loaded from the site's solar system; never from the request body. */
  lastCleaningDate?: string | Date | null;
  /** When the owner last edited the system; a snapshot from before that is not reused. */
  systemUpdatedAt?: string;
  /** The site's own share (SelfUseService); without it, the payload's or the default one. */
  selfUse?: SelfUse;
}

@Injectable()
export class DashboardService {
  private readonly logger = new Logger(DashboardService.name);

  constructor(
    private readonly engineClientService: EngineClientService,
    private readonly snapshotWriter: SnapshotWriterService,
    private readonly freshnessPolicy: FreshnessPolicyService,
    private readonly weatherIngestion: WeatherIngestionService,
    private readonly solarIngestion: SolarIngestionService,
    private readonly airQualityIngestion: AirQualityIngestionService,
    private readonly intelligence: IntelligenceEvaluatorService,
    private readonly lossPeriods: LossPeriodService
  ) {}

  async aggregate(
    payload: AggregateDashboardRequestDto,
    correlationId?: string,
    options: AggregateOptions = {}
  ) {
    const siteBacked = options.persistence === "site";
    const generatedAt = payload.generatedAt ?? new Date().toISOString();
    const lossPercent = payload.lossPercent ?? 14;
    const startedAt = Date.now();
    const tariff = resolveTariff(payload.tariff, options.selfUse);

    // ─── Step 1: Check for fresh cached snapshot ──────────────────────
    const existingSnapshot = siteBacked
      ? await this.snapshotWriter.getCurrentSnapshot(payload.siteId)
      : null;

    const editedSince =
      options.systemUpdatedAt !== undefined &&
      existingSnapshot !== null &&
      existingSnapshot.fetchedAt < new Date(options.systemUpdatedAt);

    if (
      existingSnapshot &&
      !editedSince &&
      this.freshnessPolicy.isFresh(existingSnapshot.fetchedAt, "weather_current")
    ) {
      const cachedAggregate = existingSnapshot.aggregateJson as Record<string, unknown> | null;

      // New rates or a new self-use share change every money value in it.
      if (
        cachedAggregate &&
        sameTariff(cachedAggregate.tariff, tariff) &&
        !(await this.hasBetterExpectation(cachedAggregate, payload))
      ) {
        this.logger.log(
          JSON.stringify({
            event: "dashboard.aggregate.cache_hit",
            correlationId,
            siteId: payload.siteId,
            snapshotAge: Date.now() - existingSnapshot.fetchedAt.getTime(),
            durationMs: Date.now() - startedAt
          })
        );
        return this.withIntelligence(cachedAggregate);
      }
    }

    // ─── Step 2: Fetch fresh data from providers ──────────────────────
    try {
      const [weatherSnapshot, solarBaseline, airQualitySnapshot, lossPeriod] = await Promise.all([
        this.weatherIngestion.ingestWeather({
          siteId: payload.siteId,
          latitude: payload.latitude,
          longitude: payload.longitude,
          timezone: payload.timezone
        }),
        this.solarIngestion.ingestSolarBaseline(
          {
            siteId: payload.siteId,
            latitude: payload.latitude,
            longitude: payload.longitude,
            systemSizeKw: payload.systemSizeKw,
            lossPercent,
            tilt: payload.tilt,
            azimuth: payload.azimuth
          },
          { siteBacked }
        ),
        this.airQualityIngestion.ingestAirQuality({
          siteId: payload.siteId,
          latitude: payload.latitude,
          longitude: payload.longitude,
          timezone: payload.timezone
        }),
        // Measured yesterday for the loss split: owner-verified sites only (ADR-0011).
        siteBacked
          ? this.loadLossPeriod(payload.siteId, {
              systemSizeKw: payload.systemSizeKw,
              lossPercent,
              tilt: payload.tilt,
              azimuth: payload.azimuth
            })
          : Promise.resolve(null)
      ]);

      // If both ingestions failed, fall back to stale snapshot
      if (!weatherSnapshot && !solarBaseline) {
        return this.handleTotalIngestionFailure(payload.siteId, existingSnapshot, correlationId, startedAt);
      }

      // Use ingested data or safe fallbacks for engine call
      const weatherForEngine = weatherSnapshot
        ? {
            temperature:
              daytimeTemperature(weatherSnapshot.hourlyForecast, payload.timezone, new Date(generatedAt)) ??
              weatherSnapshot.current.temperature,
            cloudCover: weatherSnapshot.current.cloudCover,
            windSpeed: weatherSnapshot.current.windSpeed,
            precipitation: weatherSnapshot.current.precipitation,
            ghi: weatherSnapshot.current.ghi
          }
        : {
            temperature: 25,
            cloudCover: 50,
            windSpeed: 3,
            precipitation: 0,
            ghi: 1000
          };

      const solarForEngine = solarBaseline
        ? {
            expectedDailyKwh: solarBaseline.expectedDailyKwh,
            expectedWeeklyKwh: solarBaseline.expectedWeeklyKwh,
            expectedMonthlyKwh: solarBaseline.expectedMonthlyKwh
          }
        : {
            expectedDailyKwh: payload.systemSizeKw * 4 * (1 - lossPercent / 100),
            expectedWeeklyKwh: payload.systemSizeKw * 4 * (1 - lossPercent / 100) * 7,
            expectedMonthlyKwh: payload.systemSizeKw * 4 * (1 - lossPercent / 100) * 30
          };

      const cleaningDays = siteBacked ? daysSinceCleaning(options.lastCleaningDate, generatedAt) : undefined;

      // ─── Step 3: Call calculation engine ───────────────────────────
      const engine = await this.engineClientService.calculateV1(
        {
          siteId: payload.siteId,
          generatedAt,
          weather: weatherForEngine,
          solar: solarForEngine,
          tariff: {
            currency: tariff.currency,
            importRate: tariff.importRate,
            exportRate: tariff.exportRate,
            selfUsePercent: tariff.selfUsePercent
          },
          ...(cleaningDays !== undefined ? { maintenance: { daysSinceCleaning: cleaningDays } } : {})
        },
        { correlationId }
      );

      const engineData = engine.data;

      // ─── Step 4: Build response (SAME shape as before) ────────────
      const baseResponse = {
        siteId: payload.siteId,
        generatedAt,
        source: "DASHBOARD_AGGREGATED_V1",
        forecast: engineData.forecast,
        soiling: engineData.soiling,
        heat: engineData.heat,
        risks: engineData.risks,
        optimization: engineData.optimization,
        financial: engineData.financial,
        benchmark: engineData.benchmark,
        selfConsumption: engineData.selfConsumption,
        providers: {
          weather: weatherSnapshot?.source ?? "fallback",
          solar: solarBaseline?.source ?? "fallback",
          engine: engine.engineBaseUrl
        },
        // Echo the tariff used for the calculation so clients can render
        // money values in the user's actual currency without a second fetch.
        tariff
      };

      // ─── Step 4b: Attach Intelligence Layer (additive, non-breaking) ────
      const response = this.withIntelligence({
        ...baseResponse,
        engineContext: {
          ghi: weatherForEngine.ghi ?? 1000,
          cloudCover: weatherForEngine.cloudCover,
          temperature: weatherForEngine.temperature,
          // Live Open-Meteo Air Quality pm10; conservative fallback when unavailable
          pm10: airQualitySnapshot?.pm10 ?? 45,
          // Real trailing dry-spell length from weather history; fallback when unavailable
          daysWithoutRain: weatherSnapshot?.daysWithoutRain ?? 5,
          // A single current reading, never period weather (X7).
          weather: { source: weatherSourceOf(weatherSnapshot), basis: "current_snapshot" },
          // The split compares the measured day with a modelled typical day; a
          // fallback or mock expectation would make the weather share arbitrary.
          ...(lossPeriod && isModelledExpectation(solarBaseline?.source) ? { lossPeriod } : {})
        },
        engineTariff: {
          importRate: tariff.importRate,
          exportRate: tariff.exportRate,
          selfUsePercent: tariff.selfUsePercent
        }
      });

      // ─── Step 5: Persist to database (fire-and-forget) ────────────
      // Only for verified, site-backed calls — never for stateless requests.
      if (siteBacked) {
        this.persistSnapshot(
          payload.siteId,
          weatherSnapshot,
          solarBaseline,
          response,
          engineData,
          new Date(startedAt)
        ).catch((err) => {
          this.logger.error(
            `Failed to persist snapshot for site ${payload.siteId}: ${
              err instanceof Error ? err.message : "unknown"
            }`
          );
        });
      }

      this.logger.log(
        JSON.stringify({
          event: "dashboard.aggregate.fresh_fetch",
          correlationId,
          siteId: payload.siteId,
          weatherProvider: weatherSnapshot?.source ?? "fallback",
          solarProvider: solarBaseline?.source ?? "fallback",
          durationMs: Date.now() - startedAt
        })
      );

      return response;
    } catch (error) {
      // ─── Step 6: Total failure fallback to stale snapshot ──────────
      return this.handleTotalIngestionFailure(payload.siteId, existingSnapshot, correlationId, startedAt, error);
    }
  }

  /**
   * When everything fails (providers + engine), return stale snapshot data
   * rather than throwing a 500 error. Dashboard uptime > data freshness.
   */
  private handleTotalIngestionFailure(
    siteId: string,
    existingSnapshot: any,
    correlationId: string | undefined,
    startedAt: number,
    error?: unknown
  ) {
    if (existingSnapshot?.aggregateJson) {
      this.logger.warn(
        JSON.stringify({
          event: "dashboard.aggregate.stale_fallback",
          correlationId,
          siteId,
          snapshotAge: Date.now() - existingSnapshot.fetchedAt.getTime(),
          durationMs: Date.now() - startedAt,
          reason: error instanceof Error ? error.message : "ingestion_failed"
        })
      );
      return this.withIntelligence(existingSnapshot.aggregateJson);
    }

    // No snapshot at all — this is a truly new site with no data
    this.logger.error(
      JSON.stringify({
        event: "dashboard.aggregate.total_failure",
        correlationId,
        siteId,
        durationMs: Date.now() - startedAt,
        reason: error instanceof Error ? error.message : "no_snapshot_available"
      })
    );

    // Re-throw so the controller returns a proper error
    if (error instanceof Error) throw error;
    throw new Error(`Dashboard aggregate failed for site ${siteId} — no cached data available`);
  }

  /**
   * Persists weather, solar, and aggregate data to the snapshot tables.
   * Also extracts benchmark data to create/update the daily summary.
   * Runs as fire-and-forget to not block the response.
   */
  private async persistSnapshot(
    siteId: string,
    weatherSnapshot: any,
    solarBaseline: any,
    aggregateResponse: any,
    engineData: any,
    inputsReadAt: Date
  ) {
    // Stateless aggregate calls may reference site ids that are not persisted
    // (e.g. anonymous demo payloads) — skip persistence instead of violating FKs.
    const siteExists = await this.snapshotWriter.siteExists(siteId);
    if (!siteExists) {
      this.logger.debug(`Skipping snapshot persistence for unknown site ${siteId}`);
      return;
    }

    // Save current snapshot
    await this.snapshotWriter.saveCurrentSnapshot({
      siteId,
      // When the inputs were read, so an edit made during the build still counts as newer.
      fetchedAt: inputsReadAt,
      weatherJson: weatherSnapshot ?? {},
      solarJson: solarBaseline ?? {},
      aggregateJson: aggregateResponse
    });

    // Extract benchmark data for daily summary logging
    const benchmark = engineData.benchmark;
    const soiling = engineData.soiling;
    const heat = engineData.heat;
    const financial = engineData.financial;

    if (benchmark) {
      await this.snapshotWriter.saveDailySummary({
        siteId,
        date: new Date(),
        expectedKwh: benchmark.expectedProductionKwh ?? 0,
        actualKwh: benchmark.actualProductionKwh ?? 0,
        deviationPercent: benchmark.productionDeviationPercent ?? 0,
        // The score is only a placeholder when dirt is not estimated.
        soilingScore: soiling?.basis === "unknown" ? null : soiling?.score,
        heatScore: heat?.score,
        dailySavings: financial?.dailyEstimatedSavings
      });
    }
  }

  /**
   * Appends the Intelligence Layer output to an aggregate response.
   *
   * Non-breaking: never throws, skips when the payload is missing the
   * required fields, and preserves an already-present `intelligence`
   * block on cached snapshots to avoid recompute.
   */
  private withIntelligence<T extends Record<string, unknown>>(response: T): T {
    if (!response || typeof response !== "object") return response;
    if ((response as { intelligence?: unknown }).intelligence) return response;

    if (!this.isIntelligenceInput(response)) return response;

    try {
      const intelligence = this.intelligence.evaluate(response);
      return { ...response, intelligence };
    } catch (error) {
      this.logger.warn(
        `Intelligence evaluation failed: ${error instanceof Error ? error.message : "unknown"}`
      );
      return response;
    }
  }

  private isIntelligenceInput(value: unknown): value is IntelligenceInput {
    if (!value || typeof value !== "object") return false;
    const v = value as Record<string, unknown>;
    return (
      typeof v.siteId === "string" &&
      typeof v.generatedAt === "string" &&
      !!v.forecast &&
      !!v.soiling &&
      !!v.heat &&
      !!v.risks &&
      !!v.optimization &&
      !!v.financial &&
      !!v.benchmark &&
      !!v.selfConsumption
    );
  }

  /** The snapshot holds the rough estimate, and CAMS has finished the location since. */
  private hasBetterExpectation(aggregate: Record<string, unknown>, at: { latitude: number; longitude: number }): Promise<boolean> {
    const providers = aggregate.providers as { solar?: unknown } | undefined;
    return this.solarIngestion.canImprove(providers?.solar, at);
  }

  private async loadLossPeriod(siteId: string, system: LossPeriodSystem): Promise<LossPeriod | null> {
    try {
      return await this.lossPeriods.forSite(siteId, system);
    } catch (error) {
      this.logger.warn(`Loss period unavailable for site ${siteId}: ${describeError(error)}`);
      return null;
    }
  }
}

/** The tariff every money value of one aggregate is computed with. */
export interface ResolvedTariff extends SelfUse {
  currency: string;
  importRate: number;
  exportRate: number;
  /** "default": the site has no saved tariff, so the screens say the rates are ours. */
  ratesSource: "owner" | "default";
}

export function resolveTariff(tariff: AggregateDashboardRequestDto["tariff"], selfUse?: SelfUse): ResolvedTariff {
  return {
    currency: tariff?.currency ?? "ILS",
    importRate: tariff?.importRate ?? 0.6,
    exportRate: tariff?.exportRate ?? 0.2,
    ratesSource: tariff ? "owner" : "default",
    ...(selfUse ?? selfUseBasis(tariff?.selfUsePercent))
  };
}

/** Whether a stored aggregate was computed with this tariff. */
export function sameTariff(stored: unknown, tariff: ResolvedTariff): boolean {
  if (!stored || typeof stored !== "object") return false;
  const values = stored as Record<string, unknown>;
  return (Object.keys(tariff) as (keyof ResolvedTariff)[]).every((key) => values[key] === tariff[key]);
}
