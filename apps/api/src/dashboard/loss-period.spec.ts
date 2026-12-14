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
  const synced = new Date("2026-12-14T07:45:00Z");

  it("sums the day in kWh when it is synced and covers the daylight hours", () => {
    expect(measuredDayKwh({ day, lastSyncAt: synced, totalWh: 18_432.4, coveredMinutes: 600, daylightHours: 10 })).toBe(18.432);
  });

  it("is null when the day may be incomplete", () => {
    expect(measuredDayKwh({ day, lastSyncAt: new Date("2026-12-13T15:00:00Z"), totalWh: 9000, coveredMinutes: 600, daylightHours: 10 })).toBeNull();
    expect(measuredDayKwh({ day, lastSyncAt: null, totalWh: 9000, coveredMinutes: 600, daylightHours: 10 })).toBeNull();
    expect(measuredDayKwh({ day, lastSyncAt: synced, totalWh: null, coveredMinutes: null, daylightHours: 10 })).toBeNull();
    // A logger that uploaded only the morning: 4 of 10 daylight hours.
    expect(measuredDayKwh({ day, lastSyncAt: synced, totalWh: 6000, coveredMinutes: 240, daylightHours: 10 })).toBeNull();
  });

  it("keeps a covered zero day", () => {
    expect(measuredDayKwh({ day, lastSyncAt: synced, totalWh: 0, coveredMinutes: 1440, daylightHours: 10 })).toBe(0);
  });
});
