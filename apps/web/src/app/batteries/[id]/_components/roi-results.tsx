import { AlertTriangle, CheckCircle2, CircleDashed } from "lucide-react";
import { cn } from "@/lib/utils";
import type { BatteryRoiResponse } from "@/lib/contracts/batteries";
import { roiResultView, type RoiCaseView } from "@/lib/view-models/battery-roi";
import { formatMoney, formatYears } from "@/lib/view-models/battery-display";

function CaseCard({ title, note, view, currency, tone }: { title: string; note: string; view: RoiCaseView; currency: string | null; tone: "binding" | "scenario" }) {
  const rows: [string, string][] = [
    ["Net per year (first year)", formatMoney(view.annualNet, currency)],
    ["Pays back in", formatYears(view.paybackYears)],
    ["Net over the period", formatMoney(view.horizonNet, currency)],
    ["Value today (NPV)", formatMoney(view.netPresentValue, currency)],
  ];
  return (
    <article className={cn("glass-card flex flex-col gap-3 rounded-2xl p-6 text-card-foreground", tone === "scenario" && "border border-dashed border-amber-500/40")} data-testid={`roi-case-${tone}`}>
      <header className="flex items-start gap-3">
        <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", tone === "binding" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-amber-500/10 text-amber-700 dark:text-amber-300")}>
          {tone === "binding" ? <CheckCircle2 className="size-4" aria-hidden /> : <CircleDashed className="size-4" aria-hidden />}
        </span>
        <div className="min-w-0">
          <h3 className="text-base font-semibold">{title}</h3>
          <p className="text-xs text-muted-foreground">{note}</p>
        </div>
      </header>
      {view.available ? (
        <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {rows.map(([label, value]) => (
            <div key={label} className="min-w-0 rounded-xl bg-muted/50 p-3">
              <dt className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{label}</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums whitespace-nowrap">{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <div role="note" className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
          <p className="font-medium">No result: the income lines ask more of the battery than it can deliver.</p>
          <ul className="mt-1 list-disc pl-5 text-muted-foreground">{view.issues.map((i) => <li key={i}>{i}</li>)}</ul>
        </div>
      )}
      {view.warrantyExceededInYear !== null ? (
        <p className="text-xs text-amber-700 dark:text-amber-300">The warranty&apos;s energy limit is reached in year {view.warrantyExceededInYear}.</p>
      ) : null}
    </article>
  );
}

export function RoiResults({ response, currency }: { response: BatteryRoiResponse; currency: string | null }) {
  const view = roiResultView(response);
  return (
    <section aria-label="Earnings result" className="space-y-4" data-testid="roi-results">
      <div className="fill-grid grid gap-4 md:grid-cols-2">
        <CaseCard title="Certain today" note="Only income under rules that are in force for your site." view={view.binding} currency={currency} tone="binding" />
        <CaseCard
          title="If pending rules pass"
          note={view.differs ? "Adds income that depends on proposals. Not a promise." : "Pending rules do not change this result."}
          view={view.scenario}
          currency={currency}
          tone="scenario"
        />
      </div>
      <div className="glass-card rounded-2xl p-6 text-card-foreground">
        <h3 className="text-base font-semibold">Income lines</h3>
        <ul className="mt-2 divide-y divide-border/60">
          {view.streams.map((s) => (
            <li key={s.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium">{s.title}</p>
                <p className="text-xs text-muted-foreground">
                  {s.includedInBinding ? "Counted as certain" : `Not certain: ${s.binding ?? "left out"}`}
                  {!s.includedInScenario ? ` · Left out of the scenario: ${s.scenario ?? "left out"}` : ""}
                </p>
              </div>
              <p className="text-sm font-semibold tabular-nums whitespace-nowrap">{formatMoney(s.annualValue, currency)} / year</p>
            </li>
          ))}
        </ul>
        {view.rules.length > 0 ? (
          <div className="mt-4 border-t border-border/60 pt-3">
            <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Rules checked for this site</h4>
            <ul className="mt-2 space-y-1 text-sm">
              {view.rules.map((r) => (
                <li key={r.code}>
                  <a href={r.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="font-medium text-primary underline-offset-4 hover:underline">{r.code}</a>
                  <span className="text-muted-foreground"> · {r.status} · {r.effect}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      {view.countryUnknown || view.assumed.length > 0 ? (
        <div role="note" className="flex gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden />
          <div className="space-y-1">
            {view.countryUnknown ? <p>Your site&apos;s country could not be found from its address, so no rule can count as certain yet.</p> : null}
            {view.assumed.length > 0 ? <p>Assumed because the battery has no stored value: {view.assumed.join(", ")}. Add them to the battery for a firmer result.</p> : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
