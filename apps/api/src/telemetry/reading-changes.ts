import type { IntervalReading } from "./connectors/inverter-connector.interface";
import { localDayOf } from "./connectors/site-time";

export interface StoredReading extends IntervalReading {
  id: string;
}

export interface ReadingChanges {
  /** Stored rows the vendor's answer replaces. */
  deleteIds: string[];
  create: IntervalReading[];
  /** Starts of stored days kept because the answer for them was cut short. */
  keptDays: Date[];
}

const endOf = (r: IntervalReading) => r.timestamp.getTime() + r.intervalMinutes * 60_000;
const lastEnd = (rows: IntervalReading[]) => Math.max(...rows.map(endOf));
const totalWh = (rows: IntervalReading[]) => rows.reduce((sum, r) => sum + r.productionWh, 0);
const same = (a: IntervalReading, b: IntervalReading) =>
  a.productionWh === b.productionWh && a.intervalMinutes === b.intervalMinutes;

function groupByDay<T extends IntervalReading>(rows: T[], timeZone: string): Map<number, T[]> {
  const days = new Map<number, T[]>();
  let day = { start: new Date(NaN), end: new Date(NaN) };
  for (const row of rows) {
    if (!(row.timestamp >= day.start && row.timestamp < day.end)) day = localDayOf(row.timestamp, timeZone);
    const key = day.start.getTime();
    days.set(key, [...(days.get(key) ?? []), row]);
  }
  return days;
}

/**
 * What a sync writes, given one vendor's stored rows and its new answer for
 * the same window. A moment or day the answer does not cover keeps its rows.
 *
 * Interval vendors: a changed interval is corrected, a new one added.
 * Whole-day vendors: a covered day is replaced, because its intervals may be
 * cut differently. An answer that stops earlier and holds less energy than
 * the stored day was cut short, so that day is kept. The first import of a
 * connection takes the answer as it is: stored rows may be another system's.
 */
export function readingChanges(input: {
  stored: StoredReading[];
  fetched: IntervalReading[];
  replacesWholeDays: boolean;
  firstImport: boolean;
  timeZone: string;
}): ReadingChanges {
  const { stored, fetched, replacesWholeDays, firstImport, timeZone } = input;
  if (!replacesWholeDays) {
    const byTime = new Map(stored.map((r) => [r.timestamp.getTime(), r]));
    const changed = fetched.filter((r) => {
      const old = byTime.get(r.timestamp.getTime());
      return !old || !same(old, r);
    });
    return {
      deleteIds: changed.flatMap((r) => byTime.get(r.timestamp.getTime())?.id ?? []),
      create: changed,
      keptDays: []
    };
  }

  const changes: ReadingChanges = { deleteIds: [], create: [], keptDays: [] };
  const storedDays = groupByDay(stored, timeZone);
  for (const [day, rows] of groupByDay(fetched, timeZone)) {
    const old = storedDays.get(day) ?? [];
    const cutShort = !firstImport && old.length > 0 && lastEnd(rows) < lastEnd(old) && totalWh(rows) < totalWh(old);
    if (cutShort) {
      changes.keptDays.push(new Date(day));
      continue;
    }
    changes.deleteIds.push(...old.map((r) => r.id));
    changes.create.push(...rows);
  }
  return changes;
}
