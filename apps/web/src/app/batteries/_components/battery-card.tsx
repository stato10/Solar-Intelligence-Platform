import Link from "next/link";
import { BatteryCharging, Calculator } from "lucide-react";
import type { Battery } from "@/lib/contracts/batteries";
import { batteryFacts, batteryTitle } from "@/lib/view-models/battery-form";
import { BatteryFormDialog } from "./battery-form-dialog";
import { DeleteBatteryButton } from "./delete-battery-button";
import { ProvenanceChip } from "./provenance-chip";

export function BatteryCard({ battery, today }: { battery: Battery; today: string }) {
  const facts = batteryFacts(battery);
  return (
    <article className="glass-card flex flex-col gap-4 rounded-2xl p-6 text-card-foreground" data-testid="battery-card">
      <header className="flex items-start gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <BatteryCharging className="size-4" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold">{batteryTitle(battery)}</h2>
          <p className="text-xs text-muted-foreground">{[battery.manufacturer, battery.model].filter(Boolean).join(" ") || "Make and model not set"}</p>
        </div>
      </header>
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {facts.map((fact) => (
          <div key={fact.field} className="min-w-0 rounded-xl bg-muted/50 p-3">
            <dt className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{fact.label}</dt>
            <dd className="mt-1 space-y-1">
              <p className="text-sm font-semibold tabular-nums">{fact.value}</p>
              {fact.value !== "—" ? <ProvenanceChip provenance={battery.provenance} field={fact.field} /> : null}
            </dd>
          </div>
        ))}
      </dl>
      {battery.passportUrl ? (
        <a href={battery.passportUrl} target="_blank" rel="noopener noreferrer nofollow" className="w-fit text-xs font-medium text-primary underline-offset-4 hover:underline">
          Open battery passport
        </a>
      ) : null}
      <footer className="mt-auto flex flex-wrap items-center gap-2 pt-2">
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
