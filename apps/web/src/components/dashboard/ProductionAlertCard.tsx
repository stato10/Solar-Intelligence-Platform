import Link from "next/link";
import { TrendingDown } from "lucide-react";
import type { ProductionAlertViewModel } from "@/lib/view-models/production-alert";
import { cn } from "@/lib/utils";

/** A measured drop in production, with its cost and what to do (ADR-0014). */
export function ProductionAlertCard({ alert }: { alert: ProductionAlertViewModel }) {
  const danger = alert.tone === "danger";
  return (
    <section
      aria-labelledby="production-alert-title"
      data-testid="production-alert"
      className={cn("rounded-2xl border p-5 text-card-foreground md:p-6", danger ? "state-danger" : "state-warning")}
    >
      <div className="flex items-start gap-3">
        <TrendingDown aria-hidden className={cn("mt-0.5 size-6 shrink-0", danger ? "text-danger" : "text-warning")} />
        <div className="min-w-0">
          <h2 id="production-alert-title" className="text-lg font-semibold">{alert.title}</h2>
          <p className="text-sm text-muted-foreground">{alert.period}</p>
        </div>
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-3">
        {alert.figures.map((figure) => (
          <div key={figure.label}>
            <dt className="text-sm text-muted-foreground">{figure.label}</dt>
            <dd className={cn("tabular-nums", figure.emphasis ? "text-2xl font-bold" : "text-xl font-semibold")}>{figure.value}</dd>
          </div>
        ))}
      </dl>

      <p className="mt-5 text-base">{alert.advice}</p>
      {alert.caveat ? <p className="mt-1 text-sm text-muted-foreground">{alert.caveat}</p> : null}
      {alert.selfUseNote ? <p className="mt-1 text-sm text-muted-foreground">{alert.selfUseNote}</p> : null}
      {alert.credit ? <p className="mt-3 text-sm text-muted-foreground">{alert.credit}</p> : null}
      <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm font-medium">
        <Link href="/maintenance" className="text-primary underline-offset-4 hover:underline">Open maintenance</Link>
        {alert.tariffNote ? (
          <Link href="/settings#tariffs" className="text-primary underline-offset-4 hover:underline">{alert.tariffNote}</Link>
        ) : null}
      </div>
    </section>
  );
}
