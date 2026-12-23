/**
 * A site can exist without a solar system (onboarding stopped half way, or
 * the system was removed). Settings then creates the system from the
 * System configuration form instead of silently ignoring it (TECH_DEBT X20).
 */

/** Typical crystalline module, used only when the owner gives no panel count. */
export const DEFAULT_PANEL_WATTAGE = 400;
/** Typical module efficiency, percent; the form does not ask for it. */
export const DEFAULT_PANEL_EFFICIENCY = 20;

/** The API's limit (CreateSolarSystemDto.panelCount). */
export const MAX_PANEL_COUNT = 1000;

export interface NewSolarSystemValues {
  systemSizeKw: number | "";
  tiltDegrees: number | "";
  azimuthDegrees: number | "";
  panelCount: number | "";
  panelType: string;
  inverterModel: string;
  installationDate: string;
  lastCleaningDate: string;
}

export interface NewSolarSystemPayload {
  siteId: string;
  systemSizeKw: number;
  tilt: number;
  azimuth: number;
  panelWattage: number;
  panelEfficiency: number;
  panelCount?: number;
  panelType?: string;
  inverterType?: string;
  installationDate?: string;
  lastCleaningDate?: string;
}

const isNumber = (v: number | ""): v is number => typeof v === "number" && Number.isFinite(v);

/** The create payload, or the reason the form cannot create a system yet. */
export function newSolarSystemPayload(
  siteId: string,
  values: NewSolarSystemValues,
): { payload: NewSolarSystemPayload } | { error: string } {
  const { systemSizeKw: size, tiltDegrees: tilt, azimuthDegrees: azimuth, panelCount } = values;
  if (!isNumber(size) || size < 0.1 || !isNumber(tilt) || tilt < 0 || tilt > 90 || !isNumber(azimuth) || azimuth < 0 || azimuth > 360) {
    return { error: "To add your system, enter its size (kW), tilt (0-90°) and azimuth (0-360°)." };
  }
  if (isNumber(panelCount) && panelCount > MAX_PANEL_COUNT) {
    return { error: `Panel count can be at most ${MAX_PANEL_COUNT}; leave it empty for larger systems.` };
  }
  const count = isNumber(panelCount) && panelCount >= 1 ? Math.round(panelCount) : undefined;
  const payload: NewSolarSystemPayload = {
    siteId,
    systemSizeKw: size,
    tilt,
    azimuth,
    panelWattage: count ? Math.max(1, Math.round((size * 1000) / count)) : DEFAULT_PANEL_WATTAGE,
    panelEfficiency: DEFAULT_PANEL_EFFICIENCY,
  };
  if (count) payload.panelCount = count;
  if (values.panelType.trim()) payload.panelType = values.panelType.trim();
  if (values.inverterModel.trim()) payload.inverterType = values.inverterModel.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(values.installationDate)) payload.installationDate = values.installationDate;
  if (/^\d{4}-\d{2}-\d{2}$/.test(values.lastCleaningDate)) payload.lastCleaningDate = values.lastCleaningDate;
  return { payload };
}
