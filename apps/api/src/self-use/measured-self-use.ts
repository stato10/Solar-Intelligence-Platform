/** One full local day of a site's meter, watt-hours. */
export interface ExportDay {
  producedWh: number;
  exportedWh: number;
}

/** Days needed before the meter replaces the estimate. */
export const MIN_METERED_DAYS = 30;
/** Most of a year: enough to replace the owner's own yearly figure, which one season cannot. */
export const FULL_YEAR_METERED_DAYS = 300;
/** This many days in a row without a single exported Wh is a meter that stopped, not a home that used it all. */
const SILENT_METER_DAYS = 14;

/**
 * Percent of the production that was not sold, over all days together (a sunny
 * day counts more than a dark one). `days` in date order. Null when there is no
 * usable meter: vendors answer 0 for an export they do not know, so days before
 * the first real export and long silent stretches do not count.
 */
export function measuredSelfUse(days: ExportDay[]): { percent: number; days: number } | null {
  const metered = withoutSilentDays(days.slice(Math.max(0, days.findIndex((d) => d.exportedWh > 0))));
  const produced = metered.reduce((sum, d) => sum + d.producedWh, 0);
  const exported = metered.reduce((sum, d) => sum + d.exportedWh, 0);
  if (metered.length < MIN_METERED_DAYS || produced <= 0) return null;
  return { percent: Math.round(Math.min(1, Math.max(0, 1 - exported / produced)) * 100), days: metered.length };
}

function withoutSilentDays(days: ExportDay[]): ExportDay[] {
  const kept: ExportDay[] = [];
  let silent: ExportDay[] = [];
  const closeRun = () => {
    if (silent.length < SILENT_METER_DAYS) kept.push(...silent);
    silent = [];
  };
  for (const day of days) {
    if (day.exportedWh === 0) {
      silent.push(day);
      continue;
    }
    closeRun();
    kept.push(day);
  }
  closeRun();
  return kept;
}
