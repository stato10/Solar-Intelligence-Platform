import { Injectable, Logger } from "@nestjs/common";
import { CurrentStatusService } from "./current-status.service";
import {
  DashboardIntelligence,
  IntelligenceAlert,
  IntelligenceInput,
  IntelligenceSeverity,
  LossBreakdownFailure,
  monthlyShiftSavings
} from "./intelligence.types";
import { MaintenanceIntelligenceService } from "./maintenance-intelligence.service";
import { OpportunityEngineService } from "./opportunity-engine.service";
import { ProfitLossService } from "./profit-loss.service";
import { WeatherRiskService } from "./weather-risk.service";
import { LossEngine, clampRatio, selfUseRatio, type LossBreakdown, type WeatherBasis } from "../engine/loss.engine";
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
    private readonly lossEngine: LossEngine,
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
    
    // A typical day without a reading: the expectation less the dirt and heat losses
    // every other number on the dashboard uses. The expectation (PVGIS) already holds
    // average clouds, and one hour's radiation says nothing about a day (ADR-0019).
    const { soiling, heat } = data;
    const estimatedKwh = expected * clampRatio(1 - (soiling.estimatedLossPercent + heat.estimatedLossPercent) / 100);
    const lossFactors = {
      radiation: 1,
      cloud: 1,
      temperature: 1 - heat.estimatedLossPercent / 100,
      dust: 1,
      soiling: 1 - soiling.estimatedLossPercent / 100
    };

    // Determine mode. A measured day (telemetry + that day's weather, ADR-0011)
    // takes precedence for the loss calculation.
    const period = data.engineContext?.lossPeriod;
    const actualKwh = data.engineContext?.actualKwh;
    const hasActualProduction = typeof actualKwh === "number" && Number.isFinite(actualKwh) && actualKwh >= 0;
    const mode: CalculationMode = period || hasActualProduction ? "real" : "estimated";
    const actualProduction = period
      ? period.actualKwh
      : hasActualProduction ? actualKwh! : estimatedKwh;
    let lossWeather: WeatherBasis = data.engineContext?.weather ?? { source: "defaulted", basis: "current_snapshot" };
    if (period) {
      // A measured day always comes with that day's observed weather (LossPeriodService).
      lossWeather = { source: "observed", basis: "period" };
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

    // Single unified call mapping directly to structural actions
    const engineRecommendations = this.recommendationEngine.generateRecommendations(
      lossForEngines,
      monthlyShiftSavings(data.selfConsumption.estimatedSavingsIls),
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
      engineRecommendations
    };
  }

  private sortAlerts(alerts: IntelligenceAlert[]): IntelligenceAlert[] {
    return [...alerts].sort(
      (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]
    );
  }
}
