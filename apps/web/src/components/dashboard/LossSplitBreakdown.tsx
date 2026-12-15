"use client";

import { CloudSun, Wrench } from "lucide-react";
import type { LossSplitPart, LossSplitView } from "@/lib/view-models/loss-card";

interface LossSplitBreakdownProps {
  split: LossSplitView;
  /** Formats money with two decimals: one day's parts are often under one unit. */
  money: (value: number) => string;
}

const VERDICTS: Record<LossSplitView["verdict"], string> = {
  equipment_loss: "After the weather, the system still made less than it should. Check for soiling, shading or a fault.",
  within_baseline: "After the weather, the system made what it should. The gap is the weather.",
  above_baseline: "The system made more than the weather-adjusted baseline.",
};

function PartRow({
  icon: Icon,
  title,
  hint,
  part,
  money,
  tone,
}: {
  icon: typeof CloudSun;
  title: string;
  hint: string;
  part: LossSplitPart;
  money: (value: number) => string;
  tone: "weather" | "equipment";
}) {
  // Signs from the values as shown, so a part that rounds to zero has none.
  const sign = (value: number) => (value > 0 ? "-" : value < 0 ? "+" : "");
  const shownMoney = Math.round(part.money * 100) / 100;
  return (
    <div data-testid={`loss-split-${tone}`}>
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="flex min-w-0 items-center gap-2 text-foreground">
          <Icon className={tone === "weather" ? "size-4 text-sky-600 dark:text-sky-400" : "size-4 text-amber-600 dark:text-amber-400"} aria-hidden />
          <span className="truncate">{title}</span>
        </span>
        <span className="shrink-0 whitespace-nowrap font-mono text-foreground">
          {sign(part.kwh)}{Math.abs(part.kwh)} kWh · {sign(shownMoney)}{money(Math.abs(shownMoney))}
        </span>
      </div>
      {part.sharePercent !== null ? (
        <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-muted">
          <div
            className={tone === "weather" ? "h-full rounded-full bg-sky-500/80" : "h-full rounded-full bg-amber-500/80"}
            style={{ width: `${Math.max(3, part.sharePercent)}%` }}
          />
        </div>
      ) : null}
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

/** Weather vs equipment split of a measured day's gap (ADR-0010, TECH_DEBT X11). */
export function LossSplitBreakdown({ split, money }: LossSplitBreakdownProps) {
  return (
    <section aria-label="Weather and equipment split" className="space-y-4 border-t border-border pt-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-medium uppercase tracking-widest text-muted-foreground">Why the gap</p>
        <p className="text-xs text-muted-foreground">
          Made {split.actualKwh} kWh · should have made {split.weatherAdjustedExpectedKwh} kWh in that weather
        </p>
      </div>
      <PartRow
        icon={CloudSun}
        tone="weather"
        title="Weather"
        hint="Clouds and heat that day compared with a typical day. Nothing to fix."
        part={split.weather}
        money={money}
      />
      <PartRow
        icon={Wrench}
        tone="equipment"
        title="Equipment"
        hint="What is left after the weather: soiling, shading, faults. This is the part you can act on."
        part={split.equipment}
        money={money}
      />
      <p className="text-sm text-foreground">{VERDICTS[split.verdict]}</p>
    </section>
  );
}
