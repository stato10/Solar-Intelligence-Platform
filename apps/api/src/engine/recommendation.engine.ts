import { Injectable } from "@nestjs/common";
import { LossBreakdown } from "./loss.engine";

export interface EngineRecommendation {
  id: string;
  type: "cleaning" | "hardware" | "automation" | "monitoring";
  title: string;
  message: string;
  impactIls: number;
  confidence: "low" | "medium" | "high";
  actionMode: "simulate" | "execute";
}

@Injectable()
export class RecommendationEngine {
  generateRecommendations(
    loss: LossBreakdown | null, 
    shiftSavingsMonthlyIls: number,
    selfConsumptionScore: number,
    cleaningRecommended: boolean
  ): EngineRecommendation[] {
    const recommendations: EngineRecommendation[] = [];

    // Rule 1: High Soiling/Dust Loss -> Cleaning Recommendation. The equipment part
    // may also be a fault, so the cleaning date must support it. The engine decides
    // when dirt is worth a cleaning; a fixed kWh limit here would skip small homes.
    const possibleDirtKwh = loss?.causes.equipment ?? loss?.causes.dust ?? 0;
    if (cleaningRecommended && loss && possibleDirtKwh > 0) {
      recommendations.push({
        id: "rec-cleaning-01",
        type: "cleaning",
        title: "Clean Panels Now",
        message: "High dust accumulation is suppressing production.",
        // The loss's own prices, a month of such days, like the shifting saving below.
        impactIls: (possibleDirtKwh / loss.totalLossKwh) * loss.totalMoneyLossIls * 30,
        confidence: loss.causeConfidence,
        actionMode: "execute"
      });
    }

    // Rule 2: Low Self Consumption -> Battery/Automation Recommendation
    if (selfConsumptionScore < 70) {
      recommendations.push({
        id: "rec-automation-01",
        type: "automation",
        title: "Shift Heavy Loads",
        message: "You are exporting too much power. Shift loads to peak solar hours.",
        impactIls: shiftSavingsMonthlyIls,
        confidence: "medium",
        actionMode: "simulate"
      });
    }

    // Rule 3: Missing system metrics -> Hardware Integration recommendation
    if (!loss || loss.mode === "forecast") {
      recommendations.push({
        id: "rec-monitor-01",
        type: "monitoring",
        title: "Connect Inverter API",
        message: "Connect your SolarEdge or Enphase system to get real-time loss tracking.",
        impactIls: 0,
        confidence: "high",
        actionMode: "execute"
      });
    }

    return recommendations;
  }
}
