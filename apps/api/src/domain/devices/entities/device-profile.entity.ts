export interface DeviceProfileEntity {
  id: string;
  siteId: string;
  hasBoiler: boolean;
  hasEv: boolean;
  hasDishwasher: boolean;
  hasWashingMachine: boolean;
  hasAc: boolean;
  hasBattery: boolean;
  usageFlexibilityLevel: number;
  createdAt: string;
}
