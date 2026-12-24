export interface TariffEntity {
  id: string;
  siteId: string;
  selfConsumptionRate: number;
  exportRate: number;
  /** Percent of the production used on site; null = not entered. */
  selfUsePercent: number | null;
  currency: string;
  effectiveFrom: string;
}
