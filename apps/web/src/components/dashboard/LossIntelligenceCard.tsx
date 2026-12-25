"use client";

import { Card, CardContent } from "@/components/ui/card";
import { AlertCircle, ArrowDownRight, Info, ShieldAlert, BadgeInfo } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/utils/formatters";
import { useCurrency } from "@/hooks/use-currency";
import type { IntelligenceLossBreakdown } from "@/lib/contracts/dashboard";
import { lossCardView } from "@/lib/view-models/loss-card";
import { LossSplitBreakdown } from "./LossSplitBreakdown";

interface LossIntelligenceCardProps {
  lossBreakdown?: IntelligenceLossBreakdown;
  /** Which self-use share the money is based on. */
  basisNote?: string | null;
  /** Whether no inverter is connected yet; the button leads to the page's connect card. */
  offerConnect?: boolean;
  className?: string;
}

export function LossIntelligenceCard({ lossBreakdown, basisNote, offerConnect = false, className = "" }: LossIntelligenceCardProps) {
  const { currency, locale } = useCurrency();

  if (!lossBreakdown) {
    return (
      <Card className={`shadow-sm ${className}`}>
        <CardContent className="p-6 flex items-center gap-4 text-muted-foreground">
          <Info className="w-5 h-5" />
          <span>No loss estimation data available at this time.</span>
        </CardContent>
      </Card>
    );
  }

  const { mode, totalMoneyLossIls, selfConsumptionLossIls, exportLossIls, confidence } = lossBreakdown;
  const money = (value: number) =>
    formatCurrency(Math.round(value), { currency, locale, decimals: 0 });
  const view = lossCardView(lossBreakdown);
  const preciseMoney = (value: number) => formatCurrency(value, { currency, locale, decimals: 2 });
  // With a measured split the equipment part decides; otherwise the old
  // threshold on the (one-day) total stays.
  const actionRequired = view.split
    ? view.split.verdict === "equipment_loss"
    : totalMoneyLossIls > 50;
  const barWidth = (part: number) =>
    `${Math.max(5, totalMoneyLossIls > 0 ? (part / totalMoneyLossIls) * 100 : 0)}%`;

  // Determine styling based on Mode
  const isEstimated = mode === "estimated";
  const isReal = mode === "real";
  
  const headerTheme = isReal 
    ? "from-red-500/20 to-rose-500/5 text-rose-500 border-rose-500/20" 
    : isEstimated 
      ? "from-amber-500/20 text-amber-500 border-amber-500/20" 
      : "from-blue-500/20 text-blue-400 border-blue-500/20";
      
  const TitleIcon = isReal ? ShieldAlert : isEstimated ? AlertCircle : BadgeInfo;

  return (
    <Card className={`overflow-hidden shadow-sm ${className}`}>
      {/* Dynamic Header Block */}
      <div className={`p-5 border-b bg-gradient-to-r ${headerTheme} flex items-start justify-between`}>
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <TitleIcon className="w-5 h-5" />
            <h3 className="font-bold text-lg text-foreground">
              {mode === "forecast" && "Potential Performance Loop"}
              {mode === "estimated" && "Estimated Value Loss"}
              {mode === "real" && "Real Verified Loss"}
            </h3>
            <Badge variant="outline" className={`ml-2 uppercase tracking-tight text-xs ${
              confidence === "high" ? "border-emerald-500/30 text-emerald-600 dark:text-emerald-400" :
              confidence === "medium" ? "border-amber-500/30 text-amber-700 dark:text-amber-400" :
              "border-border text-muted-foreground"
            }`}>
              {confidence} CONFIDENCE
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground pl-7">
            {mode === "forecast" && "Based heavily on historical PVGIS expectations."}
            {mode === "estimated" && "Extrapolated from real-time regional weather physics."}
            {mode === "real" && "Driven by live telemetry from your smart inverter."}
          </p>
        </div>
      </div>

      <CardContent className="p-6">
        <div className="flex flex-col gap-6">
          
          {/* Main Hook */}
          <div className="space-y-2">
            <p className="text-sm font-medium text-muted-foreground uppercase tracking-widest">Calculated Deficit</p>
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="whitespace-nowrap text-5xl font-black tracking-tighter text-foreground">
                {money(totalMoneyLossIls)}
              </span>
              <span className="text-lg font-medium text-muted-foreground" data-testid="loss-period-label">
                {view.periodLabel}
              </span>
            </div>
            <p className="text-sm text-muted-foreground">{view.periodDescription}</p>
            {basisNote && <p className="text-sm text-muted-foreground">{basisNote}</p>}
            {actionRequired && (
              <div className="flex items-center mt-2 text-rose-600 dark:text-rose-400 font-medium text-sm gap-1 bg-rose-500/10 w-fit px-2 py-1 rounded">
                <ArrowDownRight className="w-4 h-4" />
                Action required to recover profits
              </div>
            )}
            
            {/* Conversion Trigger text block */}
            {!isReal && (
              <div className="mt-4 p-3 bg-indigo-500/10 border border-indigo-500/20 rounded-lg">
                <p className="text-sm text-indigo-700 dark:text-indigo-300 font-medium tracking-wide">Confidence: {confidence.toUpperCase()}</p>
                <div className="flex items-center justify-between mt-1">
                  <p className="text-sm font-bold text-indigo-700 dark:text-indigo-400">Measured production gives a more reliable figure</p>
                  {offerConnect ? (
                    <a href="#connect" className="text-xs font-bold text-white bg-indigo-600 px-3 py-1 rounded-md hover:bg-indigo-500 transition-colors">
                      Connect System
                    </a>
                  ) : null}
                </div>
              </div>
            )}
          </div>


          {/* Explicit Breakdown */}
          <div className="flex-1 space-y-4">
            <div>
              <div className="flex justify-between gap-3 text-sm mb-1">
                <span className="min-w-0 text-foreground">Self-Consumption Valuation</span>
                <span className="shrink-0 whitespace-nowrap font-mono text-rose-600 dark:text-rose-400">-{money(selfConsumptionLossIls)}</span>
              </div>
              <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                <div 
                  className="h-full bg-rose-500/80 rounded-full" 
                  style={{ width: barWidth(selfConsumptionLossIls) }}
                />
              </div>
              <p className="text-sm text-muted-foreground mt-1">Cost incurred buying back from grid</p>
            </div>

            <div>
              <div className="flex justify-between gap-3 text-sm mb-1">
                <span className="min-w-0 text-foreground">Export Valuation</span>
                <span className="shrink-0 whitespace-nowrap font-mono text-rose-600 dark:text-rose-400">-{money(exportLossIls)}</span>
              </div>
              <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                <div 
                  className="h-full bg-amber-500/80 rounded-full" 
                  style={{ width: barWidth(exportLossIls) }}
                />
              </div>
              <p className="text-sm text-muted-foreground mt-1">Missed direct compensation payout</p>
            </div>
          </div>

        </div>

        {view.split ? (
          <div className="mt-6">
            <LossSplitBreakdown split={view.split} money={preciseMoney} />
          </div>
        ) : view.splitUnavailableNote ? (
          <p className="mt-6 border-t border-border pt-4 text-sm text-muted-foreground">{view.splitUnavailableNote}</p>
        ) : null}
        {view.irradianceCredit && (
          <p className="mt-4 text-sm text-muted-foreground" data-testid="irradiance-credit">{view.irradianceCredit}</p>
        )}
      </CardContent>
    </Card>
  );
}
