import { isNotFutureDate } from "./is-not-future-date";

describe("isNotFutureDate", () => {
  const now = Date.parse("2026-12-13T12:00:00.000Z");

  it("accepts past dates and today", () => {
    expect(isNotFutureDate("2026-01-01T00:00:00.000Z", now)).toBe(true);
    expect(isNotFutureDate("2026-12-13", now)).toBe(true);
  });

  it("accepts a day that has already started in the furthest-ahead zone (UTC+14)", () => {
    // 12:00Z on the 13th is 02:00 on the 14th in UTC+14.
    expect(isNotFutureDate("2026-12-14", now)).toBe(true);
    expect(isNotFutureDate("2026-12-14T01:00:00.000Z", now)).toBe(true);
  });

  it("rejects times later than now anywhere on Earth", () => {
    expect(isNotFutureDate("2026-12-14T03:00:00.000Z", now)).toBe(false);
    expect(isNotFutureDate("2026-12-14T11:59:00.000Z", now)).toBe(false);
    // Before UTC+14 reaches the 14th, the 14th is in the future everywhere.
    expect(isNotFutureDate("2026-12-14", Date.parse("2026-12-13T09:00:00.000Z"))).toBe(false);
  });

  it("rejects dates further in the future and non-dates", () => {
    expect(isNotFutureDate("2026-12-20T00:00:00.000Z", now)).toBe(false);
    expect(isNotFutureDate("not a date", now)).toBe(false);
    expect(isNotFutureDate(12345, now)).toBe(false);
  });
});
