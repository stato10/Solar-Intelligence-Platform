import type { DashboardAggregateData } from "@/lib/contracts/dashboard";

/** Which share of the solar production the money values treat as used at home, and where that share comes from. */
export function selfUseNote(
  tariff: Pick<NonNullable<DashboardAggregateData["tariff"]>, "selfUsePercent" | "selfUseSource"> | undefined,
): string | null {
  if (typeof tariff?.selfUsePercent !== "number") return null;
  const share = `${tariff.selfUsePercent}% of your solar used at home`;
  switch (tariff.selfUseSource) {
    case "measured":
      return `Based on ${share}, as measured by your meter.`;
    case "owner":
      return `Based on ${share}, as set in Settings.`;
    case "estimated":
      return `Based on about ${share}. We estimate this from your system size and a typical home until a meter reports it.`;
    default:
      return `Assumes ${tariff.selfUsePercent}% of your solar is used at home.`;
  }
}

/** What the money on a page is based on: default rates when the site has no tariff, and the self-use share. */
export function moneyBasisNote(tariff: DashboardAggregateData["tariff"]): string | null {
  const share = selfUseNote(tariff);
  if (tariff?.ratesSource !== "default" || tariff.importRate === undefined || tariff.exportRate === undefined) return share;
  const rate = (value: number) => `${value.toFixed(2)} ${tariff.currency ?? ""}`.trim();
  const rates = `These amounts use default rates, not your own tariff: ${rate(tariff.importRate)} per kWh bought and ${rate(tariff.exportRate)} per kWh sold. Set your rates in Settings.`;
  return share ? `${rates} ${share}` : rates;
}

/** The Settings field. */
export const SELF_USE_HELPER =
  "Leave empty: we work it out for you, from your meter or from your system size. Enter a value only if you know a better one. A full year from a connected meter always comes first.";

/** The form text: null when empty, otherwise a whole number from 0 to 100. Throws on anything else. */
export function parseSelfUsePercent(text: string): number | null {
  const value = text.trim();
  if (value === "") return null;
  if (!/^\d{1,3}$/.test(value) || Number(value) > 100) {
    throw new Error("Solar used at home must be a whole number from 0 to 100, or empty.");
  }
  return Number(value);
}
