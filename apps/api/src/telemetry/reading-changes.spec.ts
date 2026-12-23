import { readingChanges, type StoredReading } from "./reading-changes";

const at = (time: string, productionWh: number, intervalMinutes = 60) => ({
  timestamp: new Date(`2026-12-${time}:00Z`),
  productionWh,
  intervalMinutes
});
const stored = (id: string, ...args: Parameters<typeof at>): StoredReading => ({ id, ...at(...args) });
const timeZone = "Asia/Jerusalem";

describe("readingChanges for whole-day vendors", () => {
  const yesterday = [stored("y1", "13T08:00", 500), stored("y2", "13T09:00", 700)];
  const today = [stored("t1", "14T06:00", 100)];
  const plan = (fetched: ReturnType<typeof at>[], firstImport = false) =>
    readingChanges({ stored: [...yesterday, ...today], fetched, replacesWholeDays: true, firstImport, timeZone });

  it("keeps yesterday when the answer holds only today", () => {
    expect(plan([at("14T06:00", 300)])).toEqual({ deleteIds: ["t1"], create: [at("14T06:00", 300)], keptDays: [] });
  });

  it("keeps a day whose answer was cut short", () => {
    expect(plan([at("13T08:00", 500)])).toEqual({
      deleteIds: [], create: [], keptDays: [new Date("2026-12-12T22:00:00Z")]
    });
  });

  it("takes a smaller system's day on a connection's first import", () => {
    const smaller = [at("13T08:00", 500)];
    expect(plan(smaller, true)).toEqual({ deleteIds: ["y1", "y2"], create: smaller, keptDays: [] });
  });

  it("replaces a day that was cut differently, or corrected downwards to its end", () => {
    const whole = at("13T08:00", 1200, 120);
    expect(plan([whole])).toEqual({ deleteIds: ["y1", "y2"], create: [whole], keptDays: [] });
    const lower = [at("13T08:00", 400), at("13T09:00", 600)];
    expect(plan(lower)).toEqual({ deleteIds: ["y1", "y2"], create: lower, keptDays: [] });
  });

  it("splits days at the site's midnight, not at UTC's", () => {
    // 22:30 UTC on the 13th is already the 14th in Israel.
    expect(plan([at("13T22:30", 0), at("14T06:00", 300)]).deleteIds).toEqual(["t1"]);
  });
});

describe("readingChanges for interval vendors", () => {
  it("corrects a changed interval, adds a new one and leaves the rest", () => {
    const rows = [stored("a", "14T08:00", 0, 15), stored("b", "14T08:15", 200, 15), stored("c", "14T08:45", 90, 15)];
    const fetched = [at("14T08:00", 500, 15), at("14T08:15", 200, 15), at("14T08:30", 210, 15)];
    expect(readingChanges({ stored: rows, fetched, replacesWholeDays: false, firstImport: false, timeZone })).toEqual({
      deleteIds: ["a"],
      create: [fetched[0], fetched[2]],
      keptDays: []
    });
  });
});
