import Link from "next/link";
import { AlertTriangle, CheckCircle2, ChevronDown, CircleDashed } from "lucide-react";
import { cn } from "@/lib/utils";
import type { BatteryRoiResponse } from "@/lib/contracts/batteries";
import { roiResultView, type RoiCaseView, type StreamRowView } from "@/lib/view-models/battery-roi";
import { formatMoney, formatYears, roiHeadline } from "@/lib/view-models/battery-display";

const STATUS: Record<StreamRowView["status"], { label: string; className: string }> = {
  certain: { label: "Certain", className: "border-primary/25 bg-primary/10 text-primary" },
  if_approved: { label: "Only if approved", className: "border-amber-500/25 bg-amber-500/15 text-amber-800 dark:text-amber-200" },
  not_counted: { label: "Not counted", className: "border-border bg-muted text-muted-foreground" },
};

function CaseCard({ title, view, currency, years, tone }: { title: string; view: RoiCaseView; currency: string | null; years: number; tone: "binding" | "scenario" }) {
  return (
    <article className={cn("glass-card flex flex-col gap-4 rounded-2xl p-6 text-card-foreground", tone === "scenario" && "border border-dashed border-amber-500/40")} data-testid={`roi-case-${tone}`}>
      <h3 className="flex items-center gap-2 text-base font-semibold">
        {tone === "binding" ? <CheckCircle2 className="size-5 text-primary" aria-hidden /> : <CircleDashed className="size-5 text-amber-600 dark:text-amber-300" aria-hidden />}
        {title}
      </h3>
      {view.available ? (
        <>
          <dl className="grid grid-cols-2 gap-4">
            <div className="min-w-0">
              <dt className="text-sm text-muted-foreground">Per year</dt>
              <dd className="text-2xl font-semibold tabular-nums whitespace-nowrap">{formatMoney(view.annualNet, currency)}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-sm text-muted-foreground">Pays for itself in</dt>
              <dd className="text-2xl font-semibold tabular-nums">{view.horizonNet === null ? "—" : formatYears(view.paybackYears, years, view.annualNet)}</dd>
            </div>
          </dl>
          <details className="group text-sm">
            <summary className="flex w-fit cursor-pointer list-none items-center gap-1 font-medium text-primary [&::-webkit-details-marker]:hidden">
              More numbers <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <dl className="mt-2 space-y-1">
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Total after {years} years, minus the price</dt><dd className="font-medium tabular-nums">{formatMoney(view.horizonNet, currency)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Worth today (NPV)</dt><dd className="font-medium tabular-nums">{formatMoney(view.netPresentValue, currency)}</dd></div>
            </dl>
          </details>
        </>
      ) : (
        <div role="note" className="space-y-1 text-sm">
          <p className="font-medium">No result: the income lines ask more of the battery than it can give.</p>
          {view.issues.map((issue) => <p key={issue} className="text-muted-foreground">{issue}</p>)}
        </div>
      )}
      {view.warrantyExceededInYear !== null ? (
        <p className="text-sm">The warranty&apos;s energy limit is reached in year {view.warrantyExceededInYear}.</p>
      ) : null}
    </article>
  );
}

export function RoiResults({ response, currency, years }: { response: BatteryRoiResponse; currency: string | null; years: number }) {
  const view = roiResultView(response);
  const headline = roiHeadline(view, currency, years);
  return (
    <section aria-label="Earnings result" className="space-y-4" data-testid="roi-results">
      {view.countryUnknown || view.assumed.length > 0 ? (
        <div role="note" className="flex gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-600 dark:text-amber-300" aria-hidden />
          <div className="space-y-2">
            {view.countryUnknown ? (
              <p>
                <span className="font-medium">We don&apos;t know your site&apos;s country yet,</span> so no rule counts as certain.{" "}
                <Link href="/settings" className="font-medium text-primary underline-offset-4 hover:underline">Check the site address in Settings</Link>
              </p>
            ) : null}
            {view.assumed.length > 0 ? (
              <p><span className="font-medium">We assumed the {view.assumed.join(", ")}.</span> Add them to the battery for a more exact result.</p>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="glass-card space-y-1 rounded-2xl p-6 text-base text-card-foreground" data-testid="roi-headline">
        <p className="font-medium">{headline.certain}</p>
        {headline.scenario ? <p className="text-muted-foreground">{headline.scenario}</p> : null}
      </div>

      <div className={cn("fill-grid grid gap-4", view.differs && "md:grid-cols-2")}>
        <CaseCard title="Certain today" view={view.binding} currency={currency} years={years} tone="binding" />
        {view.differs ? <CaseCard title="If pending rules pass" view={view.scenario} currency={currency} years={years} tone="scenario" /> : null}
      </div>

      <div className="glass-card rounded-2xl p-6 text-card-foreground">
        <h3 className="text-base font-semibold">Income lines</h3>
        <ul className="mt-2 divide-y divide-border/60">
          {view.streams.map((s) => (
            <li key={s.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <div className="min-w-0 text-sm">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {s.title}
                  <span className={cn("rounded-full border px-2.5 py-0.5 text-sm font-medium", STATUS[s.status].className)}>{STATUS[s.status].label}</span>
                </p>
                {s.reason ? <p className="mt-1 text-muted-foreground">{s.reason}</p> : null}
              </div>
              <p className="text-base font-semibold tabular-nums whitespace-nowrap">{formatMoney(s.annualValue, currency)} / year</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
