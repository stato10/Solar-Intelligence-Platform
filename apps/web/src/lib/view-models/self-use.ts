import type { DashboardAggregateData } from "@/lib/contracts/dashboard";

/** Which share of the solar production the money values treat as used at home, and whether it is a guess. */
export function selfUseNote(tariff: DashboardAggregateData["tariff"]): string | null {
  if (typeof tariff?.selfUsePercent !== "number") return null;
  return tariff.selfUseSource === "owner"
    ? `Based on ${tariff.selfUsePercent}% of your solar used at home, as set in Settings.`
    : `Assumes ${tariff.selfUsePercent}% of your solar is used at home. Enter your own share in Settings for a better figure.`;
}

/** The form field: empty (null) or a whole number from 0 to 100. */
export function selfUseError(value: number | ""): string | null {
  if (value === "") return null;
  return Number.isInteger(value) && value >= 0 && value <= 100
    ? null
    : "Solar used at home must be a whole number from 0 to 100, or empty.";
}
