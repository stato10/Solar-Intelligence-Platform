import type { Metadata } from "next";
import Link from "next/link";
import { BatteryCharging } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { getSessionCookies } from "@/lib/api/session-data";
import { fetchRegulatoryRules, fetchSiteBatteries } from "@/lib/api/batteries";
import { cardGridColumns } from "@/lib/layout/card-grid";
import { cn } from "@/lib/utils";
import { BatteryCard } from "./_components/battery-card";
import { BatteryFormDialog } from "./_components/battery-form-dialog";
import { RulesTable } from "./_components/rules-table";

export const metadata: Metadata = {
  title: "Batteries | Solar Intelligence",
  description: "Your home batteries, where each value comes from, and the energy rules that decide what a battery can earn.",
};

function Notice({ title, body, href, cta }: { title: string; body: string; href: string; cta: string }) {
  return (
    <section className="glass-card rounded-2xl p-8 text-card-foreground">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="my-3 max-w-2xl text-sm text-muted-foreground">{body}</p>
      <Link href={href} className="text-sm font-medium text-primary underline-offset-4 hover:underline">{cta}</Link>
    </section>
  );
}

export default async function BatteriesPage() {
  const { accessToken, activeSiteId } = await getSessionCookies();
  const header = (aside?: React.ReactNode) => (
    <PageHeader
      eyebrow="Storage"
      title="Batteries"
      subtitle="Record each battery once, say where every number comes from, and see what it can earn under the rules that apply to your site."
      icon={BatteryCharging}
      aside={aside}
    />
  );
  if (!accessToken) {
    return <div className="space-y-6">{header()}<Notice title="Sign in to manage batteries" body="Batteries are stored with your site, so they need an account." href="/auth" cta="Sign in" /></div>;
  }
  if (!activeSiteId) {
    return <div className="space-y-6">{header()}<Notice title="Add your site first" body="A battery belongs to a site. Create your site and solar system in Settings, then come back." href="/settings" cta="Open Settings" /></div>;
  }

  // Errors from either list reach error.tsx; a missing site is an empty list.
  const [batteries, rules] = await Promise.all([fetchSiteBatteries(activeSiteId, accessToken), fetchRegulatoryRules(accessToken)]);
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-6">
      {header(<BatteryFormDialog key={activeSiteId} mode="create" siteId={activeSiteId} today={today} />)}
      {batteries.length === 0 ? (
        <section className="glass-card rounded-2xl p-8 text-card-foreground" data-testid="batteries-empty">
          <h2 className="text-lg font-semibold">No battery recorded yet</h2>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Add your battery with its capacity and, if you have it, its state of health. Then work out what it earns: own use at
            night, time-of-use savings, and payments that depend on regulation.
          </p>
        </section>
      ) : (
        <section aria-label="Your batteries" className={cn("fill-grid grid gap-4", cardGridColumns(batteries.length))}>
          {batteries.map((battery) => (
            <BatteryCard key={battery.id} battery={battery} today={today} />
          ))}
        </section>
      )}
      <RulesTable rules={rules} />
    </div>
  );
}
