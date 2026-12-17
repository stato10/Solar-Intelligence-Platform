import { ChevronDown, Scale } from "lucide-react";
import { cn } from "@/lib/utils";
import type { RegulatoryRule } from "@/lib/contracts/batteries";
import { ruleRowView } from "@/lib/view-models/battery-display";

const TONE = {
  binding: "border-primary/25 bg-primary/10 text-primary",
  pending: "border-amber-500/25 bg-amber-500/15 text-amber-800 dark:text-amber-200",
  inactive: "border-border bg-muted text-muted-foreground",
} as const;

/** The rules the ROI calculation checks. Collapsed: reference, not the page's main content. */
export function RulesTable({ rules }: { rules: RegulatoryRule[] }) {
  return (
    <details className="glass-card group rounded-2xl p-6 text-card-foreground" data-testid="rules-table">
      <summary className="flex cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Scale className="size-5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-base font-semibold">Energy rules we track ({rules.length})</span>
          <span className="block text-sm text-muted-foreground">Money that depends on a rule counts as certain only once the rule is in force.</span>
        </span>
        <ChevronDown className="size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      {rules.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">No rules are loaded right now.</p>
      ) : (
        <ul className="mt-4 divide-y divide-border/60">
          {rules.map((rule) => {
            const row = ruleRowView(rule);
            return (
              <li key={rule.code} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                <div className="min-w-0 text-sm">
                  <p className="font-medium">{rule.title}</p>
                  <p className="text-muted-foreground">
                    {row.jurisdiction}
                    {row.effective ? ` · ${row.effective}` : ""} ·{" "}
                    <a href={rule.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="text-primary underline-offset-4 hover:underline">
                      source
                    </a>
                  </p>
                </div>
                <span className={cn("inline-flex w-fit shrink-0 items-center rounded-full border px-3 py-1 text-sm font-medium", TONE[row.tone])}>
                  {row.effect}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </details>
  );
}
