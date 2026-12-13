"use server";

import { getApiBaseUrl } from "@/lib/api/env";
import { getSessionCookies } from "@/lib/api/session-data";
import { isUpgradeComparison, type UpgradeComparison } from "@/lib/contracts/upgrades";
import { parseUpgradeDraft, type UpgradeDraft } from "@/lib/view-models/upgrades";
import { isHourlyResult, type HourlyInputs, type HourlyResult } from "@/lib/contracts/hourly-battery";

/**
 * Forward the signed-in user's token so the API rate-limits per user rather
 * than per Next.js server; anonymous visitors share the server's IP budget.
 */
async function apiHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const { accessToken } = await getSessionCookies();
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  return headers;
}

/** Parse a response body as JSON without throwing on HTML or empty error pages. */
async function readJson(response: Response): Promise<unknown> {
  return response.json().catch(() => null);
}

function apiMessage(body: unknown): string | null {
  if (!body || typeof body !== "object" || !("message" in body)) return null;
  const { message } = body as { message: unknown };
  if (typeof message === "string") return message;
  if (Array.isArray(message) && message.every((m) => typeof m === "string")) return message.join(" ");
  return null;
}

export async function compareHourly(inputs: HourlyInputs): Promise<{data?: HourlyResult; error?: string}> {
  if (!inputs || typeof inputs.csvText !== "string" || inputs.csvText.length > 80000) return {error: "CSV must be at most 80 KB."};
  try {
    const response = await fetch(`${getApiBaseUrl()}/upgrades/hourly`, {
      method: "POST", headers: await apiHeaders(), body: JSON.stringify(inputs),
      cache: "no-store", signal: AbortSignal.timeout(10000),
    });
    const body = await readJson(response);
    if (response.status === 429) return {error: "Too many comparisons in a short time. Please wait a minute and try again."};
    if (!response.ok) {
      return {error: response.status === 400 ? apiMessage(body) ?? "Check your CSV and numeric assumptions." : "Hourly comparison is unavailable. Your inputs have been kept."};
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
      method: "POST", headers: await apiHeaders(),
      body: JSON.stringify(parsed.inputs), cache: "no-store", signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 429) return { error: "Too many comparisons in a short time. Please wait a minute and try again." };
    if (response.status === 400) {
      return { error: apiMessage(await readJson(response)) ?? "Check your inputs and try again." };
    }
    if (!response.ok) return { error: "The comparison service is unavailable. Your inputs are still here. Please try again." };
    const payload = await readJson(response);
    if (!payload || typeof payload !== "object" || !("data" in payload) || !isUpgradeComparison(payload.data)) {
      return { error: "We could not verify this comparison. Please try again." };
    }
    return { data: payload.data };
  } catch {
    return { error: "The comparison service did not respond. Your inputs are still here. Please try again." };
  }
}
