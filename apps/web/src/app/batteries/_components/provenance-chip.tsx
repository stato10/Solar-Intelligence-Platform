import { cn } from "@/lib/utils";
import type { FieldProvenance } from "@/lib/contracts/batteries";
import { provenanceLabel } from "@/lib/view-models/battery-form";

const TONE: Record<string, string> = {
  measured: "border-emerald-500/25 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  verified: "border-emerald-500/25 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  reported: "border-sky-500/25 bg-sky-500/15 text-sky-700 dark:text-sky-300",
  estimated: "border-amber-500/25 bg-amber-500/15 text-amber-700 dark:text-amber-300",
  assumed: "border-border bg-muted text-muted-foreground",
};

/** "Verified · Battery passport": how far a stored value can be trusted. */
export function ProvenanceChip({ provenance, field }: { provenance: Record<string, FieldProvenance>; field: string }) {
  const label = provenanceLabel({ provenance }, field);
  if (!label) return <span className="text-[11px] text-muted-foreground">Source not stated</span>;
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
        TONE[provenance[field]?.reliability ?? "assumed"] ?? TONE.assumed,
      )}
    >
      {label}
    </span>
  );
}
