/** Vendor timestamps are wall-clock times in the site's IANA zone, never UTC. */
export function formatSiteTime(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
  }).formatToParts(date);
  const part = (name: string) => parts.find((p) => p.type === name)!.value;
  return `${part("year")}-${part("month")}-${part("day")} ${part("hour")}:${part("minute")}:${part("second")}`;
}

export function parseSiteTime(value: string, timeZone: string): Date {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) {
    throw new Error("Invalid vendor timestamp format.");
  }
  const wall = Date.parse(value.replace(" ", "T") + "Z");
  if (!Number.isFinite(wall)) throw new Error("Invalid vendor timestamp.");
  // Sample both sides of an offset transition. Round-trip every candidate:
  // nonexistent spring times and ambiguous autumn times must never be guessed.
  const candidates = new Set<number>();
  for (let hours = -36; hours <= 36; hours += 6) {
    const probe = wall + hours * 3_600_000;
    const local = Date.parse(formatSiteTime(new Date(probe), timeZone).replace(" ", "T") + "Z");
    const candidate = wall - (local - probe);
    if (formatSiteTime(new Date(candidate), timeZone) === value) candidates.add(candidate);
  }
  if (candidates.size !== 1) {
    throw new Error("Vendor timestamp is invalid or ambiguous in the site timezone; sync requires an unambiguous interval.");
  }
  return new Date([...candidates][0]);
}
