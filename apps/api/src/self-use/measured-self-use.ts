/** One full local day of a site's meter, watt-hours. */
export interface ExportDay {
  producedWh: number;
  exportedWh: number;
}

/** Days needed before the meter replaces the estimate. */
export const MIN_METERED_DAYS = 30;

/**
 * Percent of the production that was not sold, over all days together (a sunny
 * day counts more than a dark one). `days` in date order. Null when there is no
 * usable meter: vendors answer 0 for an export they do not know, so days before
 * the first real export do not count, and "never exported" is not a measurement.
 */
export function measuredSelfUsePercent(days: ExportDay[]): number | null {
  const first = days.findIndex((d) => d.exportedWh > 0);
  if (first < 0) return null;
  const metered = days.slice(first);
  const produced = metered.reduce((sum, d) => sum + d.producedWh, 0);
  const exported = metered.reduce((sum, d) => sum + d.exportedWh, 0);
  if (metered.length < MIN_METERED_DAYS || produced <= 0) return null;
  return Math.round(Math.min(1, Math.max(0, 1 - exported / produced)) * 100);
}
