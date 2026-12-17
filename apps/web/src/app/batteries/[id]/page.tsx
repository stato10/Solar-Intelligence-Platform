import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Calculator } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { getSessionCookies, getSessionTariff } from "@/lib/api/session-data";
import { fetchBattery } from "@/lib/api/batteries";
import { batteryTitle } from "@/lib/view-models/battery-form";
import { settingsFormKey } from "@/lib/sites/active-site";
import { defaultRoiDraft } from "@/lib/view-models/battery-roi";
import { RoiCalculator } from "./_components/roi-calculator";

export const metadata: Metadata = {
  title: "Battery earnings | Solar Intelligence",
  description: "What a battery can earn or save, with certain income kept apart from income that depends on rules not yet in force.",
};

export default async function BatteryRoiPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { accessToken, activeSiteId } = await getSessionCookies();
  if (!accessToken) redirect("/batteries");
  const battery = await fetchBattery(id, accessToken);
  if (!battery) notFound();
  // The session tariff is the active site's; use it only for a battery on that site.
  // A missing tariff only loses the prefill; the owner can type the rates.
  const tariff = battery.siteId === activeSiteId ? await getSessionTariff().catch(() => null) : null;
  const usableKwh = battery.usableCapacityKwh ?? battery.nominalCapacityKwh;
  const draft = defaultRoiDraft({ importRate: tariff?.selfConsumptionRate, exportRate: tariff?.exportRate, usableKwh });

  return (
    <div className="space-y-6">
      <Link href="/batteries" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> All batteries
      </Link>
      <PageHeader
        eyebrow="Battery earnings"
        title={batteryTitle(battery)}
        subtitle={`${usableKwh} kWh usable. Add the ways this battery earns or saves; income that relies on a rule not yet in force is shown apart, as a scenario.`}
        icon={Calculator}
      />
      <RoiCalculator key={`${settingsFormKey(activeSiteId)}:${battery.id}:${battery.updatedAt}`} batteryId={battery.id} initial={draft} currency={tariff?.currency ?? null} tariffMissing={!tariff} />
    </div>
  );
}
