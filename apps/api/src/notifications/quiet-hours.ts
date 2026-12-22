import { formatSiteTime } from "../telemetry/connectors/site-time";

export interface QuietHours {
  quietHoursEnabled: boolean;
  /** HH:MM, wall-clock time in the site's zone. */
  quietStart: string;
  quietEnd: string;
}

/** True while messages should wait. The start is quiet, the end is not; equal times mean never. */
export function isQuietTime(now: Date, timeZone: string, hours: QuietHours): boolean {
  if (!hours.quietHoursEnabled) return false;
  const time = formatSiteTime(now, timeZone).slice(11, 16);
  const { quietStart: start, quietEnd: end } = hours;
  return start <= end ? time >= start && time < end : time >= start || time < end;
}
