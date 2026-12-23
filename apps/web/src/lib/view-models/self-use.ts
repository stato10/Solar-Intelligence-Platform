import type { DashboardAggregateData } from "@/lib/contracts/dashboard";

/** Which share of the solar production the money values treat as used at home, and whether it is a guess. */
export function selfUseNote(
  tariff: Pick<NonNullable<DashboardAggregateData["tariff"]>, "selfUsePercent" | "selfUseSource"> | undefined,
): string | null {
  if (typeof tariff?.selfUsePercent !== "number") return null;
  return tariff.selfUseSource === "owner"
    ? `Based on ${tariff.selfUsePercent}% of your solar used at home, as set in Settings.`
    : `Assumes ${tariff.selfUsePercent}% of your solar is used at home. Enter your own share in Settings for a better figure.`;
}

/** Shared by Settings and onboarding. */
export const SELF_USE_HELPER =
  "How much of your solar production you use yourself. The rest is sold at the export rate. Leave empty if you don't know: we assume 40%, typical for a home without a battery.";

/** The form text: null when empty, otherwise a whole number from 0 to 100. Throws on anything else. */
export function parseSelfUsePercent(text: string): number | null {
  const value = text.trim();
  if (value === "") return null;
  if (!/^\d{1,3}$/.test(value) || Number(value) > 100) {
    throw new Error("Solar used at home must be a whole number from 0 to 100, or empty.");
  }
  return Number(value);
}
