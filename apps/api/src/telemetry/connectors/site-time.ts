const FORMATTERS = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = FORMATTERS.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
    });
    FORMATTERS.set(timeZone, formatter);
  }
  return formatter;
}

/** Vendor timestamps are wall-clock times in the site's IANA zone, never UTC. */
export function formatSiteTime(date: Date, timeZone: string): string {
  const parts = formatterFor(timeZone).formatToParts(date);
  const part = (name: string) => parts.find((p) => p.type === name)!.value;
  return `${part("year")}-${part("month")}-${part("day")} ${part("hour")}:${part("minute")}:${part("second")}`;
}

/**
 * Every UTC instant whose wall-clock time in `timeZone` equals `value`, in
 * ascending order: one for a normal time, two for the repeated hour when
 * clocks go back, none for the skipped hour when clocks go forward.
 */
export function siteTimeCandidates(value: string, timeZone: string): Date[] {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) {
    throw new Error("Invalid vendor timestamp format.");
  }
  const wall = Date.parse(value.replace(" ", "T") + "Z");
  if (!Number.isFinite(wall)) throw new Error("Invalid vendor timestamp.");
  // Real offsets lie within -12h..+14h, so probing a day either side of the
  // wall time covers both sides of any offset transition. Round-trip every
  // candidate so that nonexistent times are never guessed.
  const candidates = new Set<number>();
  for (let hours = -36; hours <= 36; hours += 6) {
    const probe = wall + hours * 3_600_000;
    const local = Date.parse(formatSiteTime(new Date(probe), timeZone).replace(" ", "T") + "Z");
    const candidate = wall - (local - probe);
    if (formatSiteTime(new Date(candidate), timeZone) === value) candidates.add(candidate);
  }
  return [...candidates].sort((a, b) => a - b).map((ms) => new Date(ms));
}

/** Strict parse: throws unless `value` names exactly one instant. */
export function parseSiteTime(value: string, timeZone: string): Date {
  const candidates = siteTimeCandidates(value, timeZone);
  if (candidates.length !== 1) {
    throw new Error("Vendor timestamp is invalid or ambiguous in the site timezone; sync requires an unambiguous interval.");
  }
  return candidates[0];
}

/**
 * Resolve a chronologically ordered series of vendor wall-clock times. The
 * repeated hour after clocks go back appears twice in order, so the n-th
 * occurrence of a label maps to its n-th instant. Labels that name no
 * instant (the skipped spring hour) or occur more often than they can are
 * returned as null so the caller can drop them without failing the sync.
 */
export function resolveSiteTimeSeries(values: string[], timeZone: string): Array<Date | null> {
  const seen = new Map<string, number>();
  return values.map((value) => {
    const occurrence = seen.get(value) ?? 0;
    seen.set(value, occurrence + 1);
    const candidates = siteTimeCandidates(value, timeZone);
    return candidates[occurrence] ?? null;
  });
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** A site-local calendar day and its UTC bounds [start, end). */
export interface LocalDay {
  /** YYYY-MM-DD, site-local. */
  date: string;
  start: Date;
  end: Date;
}

/** First instant of a local date (midnight, or 01:00 when a DST change skips midnight). */
export function startOfLocalDay(date: string, timeZone: string): Date {
  for (const time of ["00:00:00", "01:00:00"]) {
    const candidates = siteTimeCandidates(`${date} ${time}`, timeZone);
    if (candidates.length > 0) return candidates[0];
  }
  throw new Error(`Cannot resolve the start of ${date} in ${timeZone}.`);
}

export const shiftLocalDate = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** The local day that contains `instant`. */
export function localDayOf(instant: Date, timeZone: string): LocalDay {
  const date = formatSiteTime(instant, timeZone).slice(0, 10);
  return { date, start: startOfLocalDay(date, timeZone), end: startOfLocalDay(shiftLocalDate(date, 1), timeZone) };
}
