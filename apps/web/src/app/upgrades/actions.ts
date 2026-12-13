"use server";

import { getApiBaseUrl } from "@/lib/api/env";
import { isUpgradeComparison, type UpgradeComparison } from "@/lib/contracts/upgrades";
import { parseUpgradeDraft, type UpgradeDraft } from "@/lib/view-models/upgrades";
import { isHourlyResult, type HourlyInputs, type HourlyResult } from "@/lib/contracts/hourly-battery";

export async function compareHourly(inputs: HourlyInputs): Promise<{data?: HourlyResult; error?: string}> {
  if (!inputs || typeof inputs.csvText !== "string" || inputs.csvText.length > 80000) return {error: "CSV must be at most 80 KB."};
  try {
    const response = await fetch(`${getApiBaseUrl()}/upgrades/hourly`, {
      method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(inputs),
      cache: "no-store", signal: AbortSignal.timeout(10000),
    });
    const body: unknown = await response.json();
    if (!response.ok) {
      const message = body && typeof body === "object" && "message" in body && typeof body.message === "string" ? body.message : "Check your CSV and numeric assumptions.";
      return {error: response.status === 400 ? message : "Hourly comparison is unavailable. Your inputs have been kept."};
    }
    if (!body || typeof body !== "object" || !("data" in body) || !isHourlyResult(body.data)) return {error: "Could not verify the hourly result."};
    return {data: body.data};
  } catch { return {error: "Hourly comparison did not respond. Your inputs have been kept."}; }
}

export async function compareUpgradeDraft(draft: UpgradeDraft): Promise<{ data: UpgradeComparison; error?: never } | { error: string; data?: never }> {
  if (!draft || typeof draft !== "object") return { error: "Enter your system details to compare upgrades." };
  const parsed = parseUpgradeDraft(draft);
  if (parsed.error || !parsed.inputs) return { error: parsed.error ?? "Check your inputs." };
  try {
    const response = await fetch(`${getApiBaseUrl()}/upgrades/compare`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(parsed.inputs), cache: "no-store", signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 400) return { error: "Check your energy balance: solar used at home cannot exceed your total annual consumption." };
    if (!response.ok) return { error: "The comparison service is unavailable. Your inputs are still here. Please try again." };
    const payload: unknown = await response.json();
    if (!payload || typeof payload !== "object" || !("data" in payload) || !isUpgradeComparison(payload.data)) {
      return { error: "We could not verify this comparison. Please try again." };
    }
    return { data: payload.data };
  } catch {
    return { error: "The comparison service did not respond. Your inputs are still here. Please try again." };
  }
}
