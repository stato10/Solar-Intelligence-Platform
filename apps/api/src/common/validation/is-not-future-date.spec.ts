import { isNotFutureDate } from "./is-not-future-date";

describe("isNotFutureDate", () => {
  const now = Date.parse("2026-12-13T12:00:00.000Z");

  it("accepts past dates and today", () => {
    expect(isNotFutureDate("2026-01-01T00:00:00.000Z", now)).toBe(true);
    expect(isNotFutureDate("2026-12-13", now)).toBe(true);
  });

  it("allows a day of clock skew for clients ahead of UTC", () => {
    expect(isNotFutureDate("2026-12-14T06:00:00.000Z", now)).toBe(true);
  });

  it("rejects dates further in the future and non-dates", () => {
    expect(isNotFutureDate("2026-12-20T00:00:00.000Z", now)).toBe(false);
    expect(isNotFutureDate("not a date", now)).toBe(false);
    expect(isNotFutureDate(12345, now)).toBe(false);
  });
});
