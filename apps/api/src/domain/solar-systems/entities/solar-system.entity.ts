export interface SolarSystemEntity {
  id: string;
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
  /** Null when the owner doesn't know. */
  lastCleaningDate: string | null;
  createdAt: string;
  updatedAt: string;
}
