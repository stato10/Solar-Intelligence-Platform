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
  const base = { day, lastSyncAt: new Date("2026-12-14T07:45:00Z"), latitude: 32.08, longitude: 34.9 };
  /** Hourly readings for local hours 0-23, `wh` in each daylight hour (07:00-17:00). */
  const readings = (wh: number, keep: (hour: number) => boolean = () => true) =>
    Array.from({ length: 24 }, (_, hour) => hour)
      .filter(keep)
      .map((hour) => ({
        timestamp: new Date(day.start.getTime() + hour * 3_600_000),
        productionWh: hour >= 7 && hour < 17 ? wh : 0,
        intervalMinutes: 60
      }));

  it("sums the day in kWh when it is synced and covers the daylight", () => {
    expect(measuredDayKwh({ ...base, readings: readings(1843.24) })).toBe(18.432);
  });

  it("is null when the day may be incomplete", () => {
    expect(measuredDayKwh({ ...base, lastSyncAt: new Date("2026-12-13T15:00:00Z"), readings: readings(900) })).toBeNull();
    expect(measuredDayKwh({ ...base, lastSyncAt: null, readings: readings(900) })).toBeNull();
    expect(measuredDayKwh({ ...base, readings: [] })).toBeNull();
    // A logger that uploaded only the morning.
    expect(measuredDayKwh({ ...base, readings: readings(900, (hour) => hour >= 7 && hour < 11) })).toBeNull();
  });

  it("does not let night readings stand in for missing daylight", () => {
    // 16 of 24 hours are covered, but only 2 of the 10 daylight hours.
    expect(measuredDayKwh({ ...base, readings: readings(900, (hour) => hour < 9 || hour >= 17) })).toBeNull();
  });

  it("keeps a covered zero day", () => {
    expect(measuredDayKwh({ ...base, readings: readings(0) })).toBe(0);
  });
});
