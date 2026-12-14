import { lastCompleteLocalDay, measuredDayKwh } from "./loss-period";

describe("lastCompleteLocalDay", () => {
  it("is yesterday in the site's zone, with UTC bounds", () => {
    // 01:30 in Israel on 14 Dec is still 13 Dec 23:30 UTC.
    expect(lastCompleteLocalDay(new Date("2026-12-13T23:30:00Z"), "Asia/Jerusalem")).toEqual({
      date: "2026-12-13",
      start: new Date("2026-12-12T22:00:00Z"),
      end: new Date("2026-12-13T22:00:00Z")
    });
  });

  it("has 23 hours on the day clocks go forward", () => {
    // Israel moved to summer time on Friday 27 March 2026 at 02:00.
    const day = lastCompleteLocalDay(new Date("2026-03-28T09:00:00Z"), "Asia/Jerusalem");
    expect(day.date).toBe("2026-03-27");
    expect((day.end.getTime() - day.start.getTime()) / 3_600_000).toBe(23);
  });
});

describe("measuredDayKwh", () => {
  const day = lastCompleteLocalDay(new Date("2026-12-14T08:00:00Z"), "Asia/Jerusalem");

  it("sums the day in kWh when the last sync is after the day ended", () => {
    expect(measuredDayKwh({ day, lastSyncAt: new Date("2026-12-14T07:45:00Z"), readingCount: 96, totalWh: 18_432.4 })).toBe(18.432);
  });

  it("is null when the day may be incomplete or has no readings", () => {
    expect(measuredDayKwh({ day, lastSyncAt: new Date("2026-12-13T15:00:00Z"), readingCount: 50, totalWh: 9000 })).toBeNull();
    expect(measuredDayKwh({ day, lastSyncAt: null, readingCount: 50, totalWh: 9000 })).toBeNull();
    expect(measuredDayKwh({ day, lastSyncAt: new Date("2026-12-14T07:45:00Z"), readingCount: 0, totalWh: null })).toBeNull();
  });

  it("keeps a measured zero day", () => {
    expect(measuredDayKwh({ day, lastSyncAt: new Date("2026-12-14T07:45:00Z"), readingCount: 96, totalWh: 0 })).toBe(0);
  });
});
