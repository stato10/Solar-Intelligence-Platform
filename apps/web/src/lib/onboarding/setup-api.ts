import type { Site } from "@/lib/contracts/onboarding";
import { API_ENDPOINTS } from "@/lib/api/endpoints";
import { createDeviceProfile, createSite, createSolarSystem, createTariff } from "@/lib/api/onboarding";
import {
  fetchDeviceProfileBySite,
  fetchSolarSystemBySite,
  fetchTariffBySite,
  patchDeviceProfile,
  patchSite,
  patchSolarSystem,
  patchTariff,
  settingsRequest,
} from "@/lib/api/settings-persist";
import type { SetupApi } from "./save-setup";

/** The browser's calls for `saveSiteAndSystem` and `saveTariffAndDevices`. */
export const setupApi: SetupApi = {
  createSite: (payload) => createSite(payload),
  patchSite: (id, payload) => patchSite(id, payload),
  // The API returns only the signed-in owner's sites.
  findSitesByName: (siteName) => {
    const query = new URLSearchParams({ search: siteName, page: "1", limit: "50" });
    return settingsRequest<Site[]>("GET", `${API_ENDPOINTS.onboarding.sites}?${query.toString()}`);
  },
  createSolarSystem: (payload) => createSolarSystem(payload),
  findSolarSystem: (siteId) => fetchSolarSystemBySite(siteId),
  patchSolarSystem: (id, payload) => patchSolarSystem(id, payload),
  createTariff: (payload) => createTariff(payload),
  findTariff: (siteId) => fetchTariffBySite(siteId),
  patchTariff: (id, payload) => patchTariff(id, payload),
  createDeviceProfile: (payload) => createDeviceProfile(payload),
  findDeviceProfile: (siteId) => fetchDeviceProfileBySite(siteId),
  patchDeviceProfile: (id, payload) => patchDeviceProfile(id, payload),
};
