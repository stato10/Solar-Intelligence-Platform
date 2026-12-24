/**
 * Settings → Tariffs. A site can exist without a tariff (onboarding stopped
 * half way), so the first save creates it instead of sending the owner back.
 */
export interface TariffValues {
  selfConsumptionRate?: number;
  exportRate?: number;
  selfUsePercent: number | null;
  currency: string;
}

export interface NewTariffPayload extends TariffValues {
  siteId: string;
  selfConsumptionRate: number;
  exportRate: number;
  effectiveFrom: string;
}

export interface TariffApi {
  create: (payload: NewTariffPayload) => Promise<unknown>;
  patch: (id: string, values: TariffValues) => Promise<unknown>;
  /** The site's tariff, when one turned up since the page loaded. */
  find: (siteId: string) => Promise<{ id: string } | null>;
}

const isConflict = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "status" in error && error.status === 409;

export async function saveSiteTariff(
  api: TariffApi,
  { siteId, tariffId, values }: { siteId: string; tariffId: string | null; values: TariffValues },
): Promise<void> {
  if (tariffId) {
    await api.patch(tariffId, values);
    return;
  }
  const { selfConsumptionRate, exportRate } = values;
  if (selfConsumptionRate === undefined || exportRate === undefined) {
    throw new Error("To add your tariff, enter both the import rate and the export rate.");
  }
  try {
    await api.create({ ...values, siteId, selfConsumptionRate, exportRate, effectiveFrom: new Date().toISOString() });
  } catch (error) {
    if (!isConflict(error)) throw error;
    const existing = await api.find(siteId);
    if (!existing) throw error;
    await api.patch(existing.id, values);
  }
}
