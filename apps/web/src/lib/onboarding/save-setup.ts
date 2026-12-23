import type { DeviceProfile, Site, SolarSystem, Tariff } from "@/lib/contracts/onboarding";
import type {
  OnboardingStep1CreateSiteRequest,
  OnboardingStep1CreateSolarSystemRequest,
} from "@/lib/contracts/onboarding-step1";
import type {
  OnboardingStep2CreateDeviceProfileRequest,
  OnboardingStep2CreateTariffRequest,
} from "@/lib/contracts/onboarding-step2";

type SystemInput = Omit<OnboardingStep1CreateSolarSystemRequest, "siteId">;

/** The calls onboarding needs, injected so the retry rules can be tested without a server. */
export interface SetupApi {
  createSite(payload: OnboardingStep1CreateSiteRequest): Promise<Site>;
  patchSite(id: string, payload: Omit<OnboardingStep1CreateSiteRequest, "userId">): Promise<Site>;
  findSitesByName(siteName: string): Promise<Site[]>;
  createSolarSystem(payload: OnboardingStep1CreateSolarSystemRequest): Promise<SolarSystem>;
  findSolarSystem(siteId: string): Promise<SolarSystem | null>;
  patchSolarSystem(
    id: string,
    payload: Omit<SystemInput, "lastCleaningDate"> & { lastCleaningDate: string | null },
  ): Promise<SolarSystem>;
  createTariff(payload: OnboardingStep2CreateTariffRequest): Promise<Tariff>;
  findTariff(siteId: string): Promise<Tariff | null>;
  patchTariff(id: string, payload: Omit<OnboardingStep2CreateTariffRequest, "siteId">): Promise<Tariff>;
  createDeviceProfile(payload: OnboardingStep2CreateDeviceProfileRequest): Promise<{ id: string }>;
  findDeviceProfile(siteId: string): Promise<DeviceProfile | null>;
  patchDeviceProfile(
    id: string,
    payload: Omit<OnboardingStep2CreateDeviceProfileRequest, "siteId">,
  ): Promise<{ id: string }>;
}

function hasStatus(error: unknown, status: number): boolean {
  return error instanceof Error && (error as Error & { status?: unknown }).status === status;
}

/**
 * Create a site's record, or update the one an earlier try already created.
 * The API answers 409 when the site has one.
 */
async function createOrUpdate<T>(
  create: () => Promise<T>,
  find: () => Promise<{ id: string } | null>,
  update: (id: string) => Promise<T>,
): Promise<T> {
  try {
    return await create();
  } catch (error) {
    if (!hasStatus(error, 409)) throw error;
    const existing = await find();
    if (!existing) throw error;
    return update(existing.id);
  }
}

/**
 * A site with the same name and place whose setup never finished. It covers
 * what this page cannot remember: a reload, or a site that was saved while its
 * answer got lost. A finished site is left alone.
 */
async function findUnfinishedSite(
  api: SetupApi,
  site: OnboardingStep1CreateSiteRequest,
): Promise<string | null> {
  const same = (await api.findSitesByName(site.siteName)).filter(
    (candidate) =>
      candidate.siteName === site.siteName &&
      candidate.address === site.address &&
      candidate.latitude === site.latitude &&
      candidate.longitude === site.longitude,
  );
  for (const candidate of same) {
    // The device profile is the last thing onboarding saves.
    if (!(await api.findDeviceProfile(candidate.id))) return candidate.id;
  }
  return null;
}

async function saveSite(
  api: SetupApi,
  site: OnboardingStep1CreateSiteRequest,
  knownSiteId: string | null,
): Promise<string> {
  if (knownSiteId) {
    const { siteName, address, latitude, longitude, timezone } = site;
    try {
      return (await api.patchSite(knownSiteId, { siteName, address, latitude, longitude, timezone })).id;
    } catch (error) {
      // The site is gone: start again with a new one.
      if (!hasStatus(error, 404)) throw error;
    }
  }
  return (await findUnfinishedSite(api, site)) ?? (await api.createSite(site)).id;
}

/**
 * Save the site and its solar system. Safe to call again after any failure, or
 * after going back to change a field: it continues with what was saved.
 * `onSiteSaved` runs before the system is saved, so the caller can pass the id
 * back as `knownSiteId` when the system fails.
 *
 * Only a system this page saved is updated. One found on an earlier visit's site
 * may have been completed in Settings since, so it is kept as it is
 * (`keptExistingSystem`) instead of being replaced by the form's defaults.
 */
export async function saveSiteAndSystem(
  api: SetupApi,
  input: {
    site: OnboardingStep1CreateSiteRequest;
    system: SystemInput;
    knownSiteId: string | null;
    onSiteSaved: (siteId: string) => void;
  },
): Promise<{ siteId: string; solarSystemId: string; keptExistingSystem: boolean }> {
  const { system } = input;
  const siteId = await saveSite(api, input.site, input.knownSiteId);
  if (siteId !== input.knownSiteId) {
    const existing = await api.findSolarSystem(siteId);
    if (existing) return { siteId, solarSystemId: existing.id, keptExistingSystem: true };
  }
  input.onSiteSaved(siteId);
  const saved = await createOrUpdate(
    () => api.createSolarSystem({ ...system, siteId }),
    () => api.findSolarSystem(siteId),
    // Empty optional fields must clear what the earlier try stored.
    (id) =>
      api.patchSolarSystem(id, {
        ...system,
        inverterType: system.inverterType ?? "",
        lastCleaningDate: system.lastCleaningDate ?? null,
      }),
  );
  return { siteId, solarSystemId: saved.id, keptExistingSystem: false };
}

/**
 * Save the tariff and the devices. Safe to call again after any failure; pass
 * `isRetry` when this page already tried. A first try on a site whose setup is
 * finished is refused, so the form's defaults never replace the owner's values.
 */
export async function saveTariffAndDevices(
  api: SetupApi,
  input: {
    siteId: string;
    isRetry: boolean;
    /** Runs once the site may be saved to; from then on this page's tries are retries. */
    onFirstSave: () => void;
    tariff: Omit<OnboardingStep2CreateTariffRequest, "siteId">;
    devices: Omit<OnboardingStep2CreateDeviceProfileRequest, "siteId">;
  },
): Promise<{ tariffId: string; deviceProfileId: string }> {
  const { siteId, tariff, devices } = input;
  if (!input.isRetry && (await api.findDeviceProfile(siteId))) {
    throw new Error("This site is already set up. Change its tariff and devices in Settings.");
  }
  input.onFirstSave();
  const savedTariff = await createOrUpdate(
    () => api.createTariff({ ...tariff, siteId }),
    () => api.findTariff(siteId),
    (id) => api.patchTariff(id, tariff),
  );
  const savedDevices = await createOrUpdate(
    () => api.createDeviceProfile({ ...devices, siteId }),
    () => api.findDeviceProfile(siteId),
    (id) => api.patchDeviceProfile(id, devices),
  );
  return { tariffId: savedTariff.id, deviceProfileId: savedDevices.id };
}

/** What the owner reads when a save fails. Trying again is always safe. */
export function setupErrorMessage(error: unknown): string {
  // fetch rejects with TypeError when there is no answer, and with TimeoutError when it takes too long.
  const name = error instanceof Error ? error.name : null;
  if (name === "TypeError" || name === "TimeoutError") {
    return "The server did not answer. Your details are still here, so you can try again.";
  }
  return error instanceof Error && error.message ? error.message : "Setup failed. Please try again.";
}
