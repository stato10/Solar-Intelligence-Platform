import { getUpstreamApiBaseUrl } from "./env";
import { isBattery, isRegulatoryRule, type Battery, type RegulatoryRule } from "@/lib/contracts/batteries";

/**
 * Server-side readers for batteries and regulatory rules (ADR-0009). The API
 * checks that every battery belongs to the caller; a foreign or missing id is
 * a 404, which these readers return as null.
 */

export class BatteriesApiError extends Error {
  constructor(public readonly status: number) {
    super(`Batteries request failed with status ${status}`);
  }
}

async function getData(path: string, accessToken: string): Promise<unknown> {
  const response = await fetch(`${getUpstreamApiBaseUrl()}${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new BatteriesApiError(response.status);
  const body: unknown = await response.json().catch(() => null);
  if (!body || typeof body !== "object" || !("data" in body)) throw new BatteriesApiError(502);
  return (body as { data: unknown }).data;
}

export async function fetchSiteBatteries(siteId: string, accessToken: string): Promise<Battery[]> {
  const data = await getData(`/batteries?siteId=${encodeURIComponent(siteId)}&limit=50`, accessToken);
  return Array.isArray(data) ? data.filter(isBattery) : [];
}

export async function fetchBattery(id: string, accessToken: string): Promise<Battery | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const data = await getData(`/batteries/${id}`, accessToken);
  return isBattery(data) ? data : null;
}

export async function fetchRegulatoryRules(accessToken: string): Promise<RegulatoryRule[]> {
  const data = await getData(`/regulatory-rules?limit=50`, accessToken);
  return Array.isArray(data) ? data.filter(isRegulatoryRule) : [];
}
