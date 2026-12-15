"use client";

import { useCallback, useState } from "react";
import {
  SettingsApiError,
  createSolarSystemForSite,
  fetchSolarSystemBySite,
} from "@/lib/api/settings-persist";
import { newSolarSystemPayload, type NewSolarSystemValues } from "@/lib/settings/new-solar-system";

/**
 * Settings → System configuration for a site that has no solar system yet
 * (TECH_DEBT X20): create it once, then later saves patch it.
 */
export function useCreateMissingSystem() {
  // Id of a system created from this form, until the page refresh brings it in.
  const [createdSystemId, setCreatedSystemId] = useState<string | null>(null);

  /**
   * Create the site's missing system and return null (the create already has
   * the form's values), or the existing system's id when one turned up
   * meanwhile (409), so the caller patches it instead.
   */
  const createSystemOnce = useCallback(
    async (siteId: string, values: NewSolarSystemValues): Promise<string | null> => {
      const created = newSolarSystemPayload(siteId, values);
      if ("error" in created) throw new Error(created.error);
      try {
        const system = await createSolarSystemForSite(created.payload);
        setCreatedSystemId(system.id);
        return null;
      } catch (err) {
        if (!(err instanceof SettingsApiError) || err.status !== 409) throw err;
        const existing = await fetchSolarSystemBySite(siteId);
        if (!existing) throw err;
        setCreatedSystemId(existing.id);
        return existing.id;
      }
    },
    [],
  );

  return { createdSystemId, createSystemOnce };
}
