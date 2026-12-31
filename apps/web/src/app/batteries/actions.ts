"use server";

import { revalidatePath } from "next/cache";
import { getUpstreamApiBaseUrl } from "@/lib/api/env";
import { getSessionCookies } from "@/lib/api/session-data";
import { isBattery, isBatteryRoiResponse, type Battery, type BatteryRoiRequest, type BatteryRoiResponse } from "@/lib/contracts/batteries";

/**
 * Battery mutations and the ROI calculation, run on the server with the
 * session's token. The API validates every field and checks that the battery
 * and the site belong to the caller; these actions only shape requests and
 * turn failures into owner-readable messages.
 */

type Result<T> = { data: T; error?: never } | { error: string; data?: never };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function apiMessage(body: unknown): string | null {
  if (!isRecord(body)) return null;
  const { message } = body;
  if (typeof message === "string") return message.slice(0, 300);
  if (Array.isArray(message) && message.every((m) => typeof m === "string")) return message.join(" ").slice(0, 300);
  return null;
}

async function call(method: "POST" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<Result<unknown>> {
  const { accessToken } = await getSessionCookies();
  if (!accessToken) return { error: "Sign in to manage batteries." };
  try {
    const response = await fetch(`${getUpstreamApiBaseUrl()}${path}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    const payload: unknown = await response.json().catch(() => null);
    if (response.status === 401) return { error: "Your session has expired. Sign in again." };
    if (response.status === 404) return { error: "This battery no longer exists." };
    if (response.status === 429) return { error: "Too many requests in a short time. Please wait a minute." };
    if (response.status === 400) return { error: apiMessage(payload) ?? "Check the values and try again." };
    if (response.status === 403) return { error: apiMessage(payload) ?? "You cannot change this battery." };
    if (!response.ok) return { error: "The service is unavailable. Your inputs are kept; please try again." };
    return { data: isRecord(payload) ? payload.data : null };
  } catch {
    return { error: "The service did not respond. Your inputs are kept; please try again." };
  }
}

/**
 * `siteId` is the site the page showed. It must still be the active site, so a
 * site switch in another tab cannot put the battery on a site the owner did
 * not see. The API checks that the site belongs to the caller.
 */
export async function createBattery(siteId: string, payload: Record<string, unknown>): Promise<Result<Battery>> {
  const { activeSiteId } = await getSessionCookies();
  if (!activeSiteId || !UUID.test(activeSiteId)) return { error: "Choose a site first." };
  if (siteId !== activeSiteId) return { error: "You switched to another site. Reload the page and add the battery again." };
  if (!isRecord(payload)) return { error: "Check the values and try again." };
  const result = await call("POST", "/batteries", { ...payload, siteId: activeSiteId });
  if (result.error !== undefined) return { error: result.error };
  if (!isBattery(result.data)) return { error: "Could not read the saved battery." };
  revalidatePath("/batteries");
  return { data: result.data };
}

export async function updateBattery(id: string, payload: Record<string, unknown>): Promise<Result<Battery>> {
  if (!UUID.test(id) || !isRecord(payload)) return { error: "Check the values and try again." };
  const { siteId: _ignored, ...fields } = payload;
  void _ignored;
  const result = await call("PATCH", `/batteries/${id}`, fields);
  if (result.error !== undefined) return { error: result.error };
  if (!isBattery(result.data)) return { error: "Could not read the saved battery." };
  revalidatePath("/batteries");
  revalidatePath(`/batteries/${id}`);
  return { data: result.data };
}

export async function deleteBattery(id: string): Promise<Result<{ id: string }>> {
  if (!UUID.test(id)) return { error: "This battery no longer exists." };
  const result = await call("DELETE", `/batteries/${id}`);
  if (result.error !== undefined) return { error: result.error };
  revalidatePath("/batteries");
  return { data: { id } };
}

export async function calculateBatteryRoi(id: string, request: BatteryRoiRequest): Promise<Result<BatteryRoiResponse>> {
  if (!UUID.test(id) || !isRecord(request) || !Array.isArray(request.revenueStreams)) {
    return { error: "Check the values and try again." };
  }
  const result = await call("POST", `/batteries/${id}/roi`, request);
  if (result.error !== undefined) return { error: result.error };
  if (!isBatteryRoiResponse(result.data)) return { error: "Could not verify the ROI result. Please try again." };
  return { data: result.data };
}
