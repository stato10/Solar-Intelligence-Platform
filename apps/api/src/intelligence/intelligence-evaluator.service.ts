import { Injectable, Logger } from "@nestjs/common";
import { CurrentStatusService } from "./current-status.service";
import {
  DashboardIntelligence,
  IntelligenceAlert,
  IntelligenceInput,
  IntelligenceSeverity,
  LossBreakdownFailure
} from "./intelligence.types";
import { MaintenanceIntelligenceService } from "./maintenance-intelligence.service";
import { OpportunityEngineService } from "./opportunity-engine.service";
import { ProfitLossService } from "./profit-loss.service";
import { WeatherRiskService } from "./weather-risk.service";
import { EstimatedProductionEngine } from "../engine/estimated-production.engine";
import { LossEngine, selfUseRatio, type LossBreakdown, type WeatherBasis } from "../engine/loss.engine";
import { FinancialEngine } from "../engine/financial.engine";
import { RecommendationEngine } from "../engine/recommendation.engine";
import { CalculationMode } from "../engine/calculation-mode";

const SEVERITY_ORDER: Record<IntelligenceSeverity, number> = {
  high: 0,
  moderate: 1,
  low: 2
};

@Injectable()
export class IntelligenceEvaluatorService {
  private readonly logger = new Logger(IntelligenceEvaluatorService.name);

  constructor(
    private readonly currentStatus: CurrentStatusService,
    private readonly profitLoss: ProfitLossService,
    private readonly maintenance: MaintenanceIntelligenceService,
    private readonly weather: WeatherRiskService,
    private readonly opportunities: OpportunityEngineService,
    private readonly estimatedProductionEngine: EstimatedProductionEngine,
    private readonly lossEngine: LossEngine,
    private readonly financialEngine: FinancialEngine,
    private readonly recommendationEngine: RecommendationEngine
  ) {}

  /**
   * Pure-logic evaluation of a dashboard aggregate payload. Produces the
   * `intelligence` block appended additively to the API response.
   */
  evaluate(data: IntelligenceInput): DashboardIntelligence {
    const status = this.currentStatus.derive(data);
    const profit = this.profitLoss.derive(data);

    const maintenanceAlerts = this.maintenance.derive(data);
    const weatherAlerts = this.weather.derive(data);
    const alerts = this.sortAlerts([...maintenanceAlerts, ...weatherAlerts]);

    const opportunities = this.opportunities.derive(data);

    // --- Native Engine Subsystem ---
    const expected = data.benchmark.expectedProductionKwh;
    
    // Default safe context if not provided
    const context = data.engineContext ?? {
      ghi: 1000, cloudCover: 0, temperature: 25, pm10: 10, daysWithoutRain: 0
    };
    
    // 3. Estimated production
    const dirtEstimated = data.soiling.basis !== "unknown";
    const estimation = this.estimatedProductionEngine.estimate({
      expectedKwh: expected,
      ghi: context.ghi ?? 1000,
      ghiClearSky: 1000, // standard assumption for MVP
      cloudCoverPercent: context.cloudCover ?? 0,
      maxTemperature: context.temperature ?? 25,
      pm10: context.pm10 ?? 10,
      daysWithoutRain: context.daysWithoutRain ?? 0,
      dirtEstimated
    });

    // 4. Determine mode. A measured day (telemetry + that day's weather, ADR-0011)
    // takes precedence for the loss calculation.
    const period = data.engineContext?.lossPeriod;
    const hasActualProduction = typeof context.actualKwh === "number"
      && Number.isFinite(context.actualKwh) && context.actualKwh >= 0;
    const mode: CalculationMode = period || hasActualProduction ? "real" : "estimated";
    const actualProduction = period
      ? period.actualKwh
      : hasActualProduction ? context.actualKwh! : estimation.estimatedKwh;
    let lossFactors = estimation.factors;
    // The safe default context above is not an observation.
    let lossWeather: WeatherBasis = data.engineContext?.weather ?? { source: "defaulted", basis: "current_snapshot" };
    if (period) {
      // A measured day always comes with that day's observed weather (LossPeriodService).
      lossWeather = { source: "observed", basis: "period" };
      lossFactors = this.estimatedProductionEngine.estimate({
        expectedKwh: expected,
        ghi: 1000, // the split uses the period's plane irradiance instead (ADR-0011)
        ghiClearSky: 1000,
        cloudCoverPercent: period.weather.cloudCoverPercent,
        maxTemperature: period.weather.maxTemperatureC,
        // Dust and soiling change over days, so today's values stand in for
        // yesterday's; they only shape `causes`, not the split (ADR-0011).
        pm10: context.pm10 ?? 10,
        daysWithoutRain: context.daysWithoutRain ?? 0,
        dirtEstimated
      }).factors;
    }

    const tariffs: NonNullable<IntelligenceInput["engineTariff"]> = data.engineTariff ?? { importRate: 0.6, exportRate: 0.2 };

    let lossBreakdown: LossBreakdown | LossBreakdownFailure | null = null;
    try {
      const calculated = this.lossEngine.calculateLoss({
        expectedKwh: expected,
        actualKwh: actualProduction,
        mode,
        selfConsumptionRatio: selfUseRatio(tariffs.selfUsePercent),
        tariff: { currency: "ILS", importRate: tariffs.importRate, exportRate: tariffs.exportRate },
        factors: lossFactors,
        weather: lossWeather,
        ...(period ? { weatherAdjustedExpectedKwh: period.weatherAdjustedKwh } : {})
      });
      lossBreakdown = period && calculated
        ? {
            ...calculated,
            periodDate: period.date,
            irradianceSource: period.weather.irradianceSource ?? "open_meteo"
          }
        : calculated;
    } catch (e) {
      this.logger.error("Calculation failed for explicit loss breakdown", e instanceof Error ? e.stack : e);
      lossBreakdown = {
        error: true,
        message: "Failed to resolve calculation engine. Standard fallback active.",
        mode: "forecast"
      };
    }
    const lossForEngines = lossBreakdown && !("error" in lossBreakdown) ? lossBreakdown : null;

    // Multi-scenario engine providing local context for the Simulator
    // Dirt's share of the monthly leakage: cleaning cannot recover heat losses (X46).
    // The loss breakdown's total is one day (typical or measured), so it must
    // not stand in for a month (X23).
    const { soiling, heat } = data;
    const modelledLoss = soiling.estimatedLossPercent + heat.estimatedLossPercent;
    const cleaningGainMonthlyIls =
      modelledLoss > 0 ? (profit.maintenanceLeakageMonthlyIls * soiling.estimatedLossPercent) / modelledLoss : 0;
    const simulations = this.financialEngine.simulate(
      profit.currentMonthlyIls,
      cleaningGainMonthlyIls,
      profit.headroomMonthlyIls * 12,
      { cleaning: cleaningGainMonthlyIls > 0, battery: true, automation: false }
    );

    // Single unified call mapping directly to structural actions
    const engineRecommendations = this.recommendationEngine.generateRecommendations(
      lossForEngines,
      simulations,
      data.selfConsumption.selfConsumptionScore,
      data.soiling.cleaningRecommended
    );

    return {
      status,
      profit,
      alerts,
      opportunities,
      generatedAt: data.generatedAt,
      // Extensions - Never breaking existing contracts:
      lossBreakdown,
      estimation,
      engineRecommendations,
      simulations,
      debug: {
        expected,
        estimated: estimation.estimatedKwh,
        factors: estimation.factors
      }
    };
  }

  private sortAlerts(alerts: IntelligenceAlert[]): IntelligenceAlert[] {
    return [...alerts].sort(
      (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]
    );
  }
}
