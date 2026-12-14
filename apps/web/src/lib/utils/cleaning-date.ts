/**
 * The panels' last cleaning date is optional in onboarding: many owners
 * don't know it. An empty field means "unknown" and is simply not sent.
 */

/** Today in the browser's time zone as YYYY-MM-DD (what <input type="date"> uses). */
export function localDateValue(now: Date = new Date()): string {
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

/**
 * For useSyncExternalStore: today's date is read from the browser's clock and
 * is unknown on the server, so server rendering gets undefined (no `max`).
 */
export const noopSubscribe = (): (() => void) => () => {};
export const noServerDate = (): undefined => undefined;

/** Returns an error message, or null when the value is empty or a valid past date. */
export function validateLastCleaningDate(value: string, todayDateValue: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  // <input type="date"> yields YYYY-MM-DD; a browser that falls back to a
  // text field may not, and the string comparison below needs that format.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed) || Number.isNaN(new Date(trimmed).getTime())) {
    return "Last cleaning date must be a valid date.";
  }
  // Both are YYYY-MM-DD from <input type="date">, so string order is date order.
  if (trimmed > todayDateValue) {
    return "Last cleaning date can't be in the future.";
  }
  return null;
}

/** The request field for a cleaning date: omitted entirely when unknown. */
export function lastCleaningDatePayload(value: string): { lastCleaningDate?: string } {
  const trimmed = value.trim();
  return trimmed ? { lastCleaningDate: new Date(trimmed).toISOString() } : {};
}
