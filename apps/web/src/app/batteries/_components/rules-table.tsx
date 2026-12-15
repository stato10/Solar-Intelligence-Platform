import { Scale } from "lucide-react";
import { cn } from "@/lib/utils";
import type { RegulatoryRule } from "@/lib/contracts/batteries";
import { ruleRowView } from "@/lib/view-models/battery-display";

const TONE = {
  binding: "border-emerald-500/25 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  pending: "border-amber-500/25 bg-amber-500/15 text-amber-700 dark:text-amber-300",
  inactive: "border-border bg-muted text-muted-foreground",
} as const;

/** The rules the ROI calculation checks; their status decides binding vs scenario. */
export function RulesTable({ rules }: { rules: RegulatoryRule[] }) {
  return (
    <section className="glass-card rounded-2xl p-6 text-card-foreground" aria-labelledby="rules-heading" data-testid="rules-table">
      <header className="flex items-start gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Scale className="size-4" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 id="rules-heading" className="text-base font-semibold">Energy rules we track</h2>
          <p className="text-sm text-muted-foreground">
            Income that depends on a rule counts as certain only once the rule is enacted, in force and applies to your site&apos;s
            country. Until then it appears only in the &ldquo;if approved&rdquo; scenario.
          </p>
        </div>
      </header>
      {rules.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">No rules are loaded right now.</p>
      ) : (
        <ul className="mt-4 divide-y divide-border/60">
          {rules.map((rule) => {
            const row = ruleRowView(rule);
            return (
              <li key={rule.code} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{rule.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {row.jurisdiction} · {row.status}
                    {row.effective ? ` · ${row.effective}` : ""} · reviewed {row.reviewed}
                  </p>
                  <a href={rule.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="text-xs text-primary underline-offset-4 hover:underline">
                    Source
                  </a>
                </div>
                <span className={cn("inline-flex w-fit shrink-0 items-center rounded-full border px-2.5 py-1 text-xs font-medium", TONE[row.tone])}>
                  {row.effect}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
