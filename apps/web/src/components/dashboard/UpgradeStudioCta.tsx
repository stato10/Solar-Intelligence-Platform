import Link from "next/link";
import { ArrowRight, Layers3 } from "lucide-react";

export function UpgradeStudioCta() {
  return <Link href="/upgrades" className="group flex flex-col justify-between gap-4 rounded-2xl border border-primary/25 bg-primary/5 p-5 text-foreground transition-colors hover:bg-primary/10 sm:flex-row sm:items-center"><div className="flex items-start gap-3"><Layers3 className="mt-1 size-5 shrink-0 text-primary" /><div><h2 className="text-sm font-semibold">What is the right next step for your solar?</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">Compare storage, smarter consumption, and more panels in Upgrade Studio.</p></div></div><span className="flex shrink-0 items-center gap-2 text-xs font-medium text-primary">Compare upgrades <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" /></span></Link>;
}
