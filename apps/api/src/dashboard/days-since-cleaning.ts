const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whole days from the last panel cleaning to the dashboard's generatedAt,
 * for the engine's soiling estimate (TECH_DEBT X22). Undefined when the date
 * is unknown or unreadable; a cleaning after generatedAt counts as today.
 */
export function daysSinceCleaning(lastCleaningDate: string | Date | null | undefined, generatedAt: string): number | undefined {
  if (!lastCleaningDate) return undefined;
  const cleaned = new Date(lastCleaningDate).getTime();
  const now = Date.parse(generatedAt);
  if (!Number.isFinite(cleaned) || !Number.isFinite(now)) return undefined;
  return Math.min(Math.max(Math.floor((now - cleaned) / DAY_MS), 0), 36_500);
}
