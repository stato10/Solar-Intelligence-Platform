import type { Metadata } from "next";
import { getSessionCookies, getSessionTariff } from "@/lib/api/session-data";
import { fetchSelfUse, fetchSolarSystemBySite } from "@/lib/api/settings-persist";
import { UpgradePlanner } from "./_components/upgrade-planner";
import { HourlyPlanner } from "./_components/hourly-planner";
import { fitsExampleEnergy, type UpgradeDraft } from "@/lib/view-models/upgrades";
import type { HourlyProfile } from "@/lib/view-models/hourly-profile";

export const metadata: Metadata = {
  title: "Upgrade Studio | Solar Intelligence",
  description: "Compare storage, solar expansion, and smarter self-consumption for your existing solar system, with transparent assumptions.",
};

export default async function UpgradesPage() {
  const session = await getSessionCookies();
  const prefill: Partial<UpgradeDraft> = {};
  let prefillWarning = false;
  const profile: HourlyProfile = { systemSizeKw: null, inverter: null, importRate: null, exportRate: null, tariffCurrency: null, warning: false };
  if (session.activeSiteId && session.accessToken) {
    const [system, tariff, selfUse] = await Promise.allSettled([
      fetchSolarSystemBySite(session.activeSiteId, session.accessToken), getSessionTariff(),
      fetchSelfUse(session.activeSiteId, session.accessToken),
    ]);
    if (system.status === "fulfilled" && system.value) {
      prefill.systemSizeKw = String(system.value.systemSizeKw);
      profile.systemSizeKw = system.value.systemSizeKw;
      profile.inverter = system.value.inverterType ?? null;
    }
    if (tariff.status === "fulfilled" && tariff.value) {
      prefill.importRate = String(tariff.value.selfConsumptionRate);
      prefill.exportRate = String(tariff.value.exportRate);
      profile.importRate = tariff.value.selfConsumptionRate;
      profile.exportRate = tariff.value.exportRate;
      profile.tariffCurrency = tariff.value.currency;
    }
    if (selfUse.status === "fulfilled" && fitsExampleEnergy(selfUse.value.selfUsePercent)) {
      prefill.selfConsumptionPercent = String(selfUse.value.selfUsePercent);
    }
    prefillWarning = system.status === "rejected" || tariff.status === "rejected";
    profile.warning = prefillWarning;
  }
  return <><HourlyPlanner key={`${session.activeSiteId ?? "visitor"}:${JSON.stringify(profile)}`} profile={profile} /><UpgradePlanner key={session.activeSiteId ?? "visitor"} prefill={prefill} prefillCurrency={profile.tariffCurrency} storageScope={session.accessToken ? session.activeSiteId ?? "visitor" : "visitor"} prefillWarning={prefillWarning} /></>;
}
