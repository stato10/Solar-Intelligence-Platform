import { formatSiteTime } from "../telemetry/connectors/site-time";

/** Site-local hours in which an email may go out. A day is judged just after midnight; nobody wants it then. */
export const SEND_FROM_HOUR = 8;
export const SEND_UNTIL_HOUR = 21;

/** About three days of retries, so a mail outage over a weekend does not lose an alert. */
export const MAX_DELIVERY_ATTEMPTS = 12;
const FIRST_RETRY_MS = 15 * 60_000;
const MAX_RETRY_MS = 8 * 3_600_000;

export function canSendAt(now: Date, timezone: string): boolean {
  const hour = Number(formatSiteTime(now, timezone).slice(11, 13));
  return hour >= SEND_FROM_HOUR && hour < SEND_UNTIL_HOUR;
}

/** When to try again if attempt number `attempt` (from 1) does not finish: 15 min, 30 min, … 8 h. */
export function retryAt(now: Date, attempt: number): Date {
  return new Date(now.getTime() + Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** (attempt - 1)));
}
