import Link from "next/link";
import { BatteryCharging, Calculator, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Battery } from "@/lib/contracts/batteries";
import { batteryKeyFacts, batteryMoreFacts, batterySources, batteryTitle, type SourceTone } from "@/lib/view-models/battery-form";
import { BatteryFormDialog } from "./battery-form-dialog";
import { DeleteBatteryButton } from "./delete-battery-button";

const DOT: Record<SourceTone, string> = { trusted: "bg-primary", reported: "bg-sky-500", estimate: "bg-amber-500" };

export function BatteryCard({ battery, today }: { battery: Battery; today: string }) {
  const more = batteryMoreFacts(battery);
  const sources = batterySources(battery);
  const makeModel = [battery.manufacturer, battery.model].filter(Boolean).join(" ");
  return (
    <article className="glass-card flex flex-col gap-5 rounded-2xl p-6 text-card-foreground" data-testid="battery-card">
      <header className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <BatteryCharging className="size-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold">{batteryTitle(battery)}</h2>
          {makeModel && makeModel !== batteryTitle(battery) ? <p className="text-sm text-muted-foreground">{makeModel}</p> : null}
        </div>
      </header>

      <dl className="grid grid-cols-3 gap-3">
        {batteryKeyFacts(battery).map((fact) => (
          <div key={fact.label} className="min-w-0">
            <dt className="text-sm text-muted-foreground">{fact.label}</dt>
            <dd className="text-xl font-semibold tabular-nums">{fact.value}</dd>
            {fact.detail ? <dd className="text-sm text-muted-foreground">{fact.detail}</dd> : null}
          </div>
        ))}
      </dl>

      {sources.length > 0 ? (
        <ul className="space-y-1 text-sm" aria-label="Where the numbers come from">
          {sources.map((line) => (
            <li key={line.label} className="flex items-center gap-2">
              <span className={cn("size-2 shrink-0 rounded-full", DOT[line.tone])} aria-hidden />
              <span><span className="font-medium">{line.label}:</span> {line.text}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {more.length > 0 || battery.passportUrl ? (
        <details className="group text-sm">
          <summary className="flex w-fit cursor-pointer list-none items-center gap-1 font-medium text-primary [&::-webkit-details-marker]:hidden">
            More details <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {more.map((fact) => (
              <div key={fact.label} className="flex justify-between gap-3 sm:block">
                <dt className="text-muted-foreground">{fact.label}</dt>
                <dd className="font-medium">{fact.value}</dd>
              </div>
            ))}
          </dl>
          {battery.passportUrl ? (
            <a href={battery.passportUrl} target="_blank" rel="noopener noreferrer nofollow" className="mt-3 inline-block font-medium text-primary underline-offset-4 hover:underline">
              Open the battery passport
            </a>
          ) : null}
        </details>
      ) : null}

      <footer className="mt-auto flex flex-wrap items-center gap-2 pt-1">
        <Link
          href={`/batteries/${battery.id}`}
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          <Calculator className="size-4" aria-hidden /> What can it earn?
        </Link>
        <BatteryFormDialog mode="update" battery={battery} today={today} />
        <DeleteBatteryButton id={battery.id} name={batteryTitle(battery)} />
      </footer>
    </article>
  );
}
