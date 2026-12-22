import { canSendAt, MAX_DELIVERY_ATTEMPTS, retryAt } from "./delivery-policy";

describe("canSendAt", () => {
  it("follows the site's clock, 08:00 to 21:00", () => {
    const tz = "Asia/Jerusalem"; // UTC+2 in winter
    expect(canSendAt(new Date("2026-12-22T05:59:00Z"), tz)).toBe(false);
    expect(canSendAt(new Date("2026-12-22T06:00:00Z"), tz)).toBe(true);
    expect(canSendAt(new Date("2026-12-22T18:59:00Z"), tz)).toBe(true);
    expect(canSendAt(new Date("2026-12-22T19:00:00Z"), tz)).toBe(false);
    expect(canSendAt(new Date("2026-12-21T22:10:00Z"), tz)).toBe(false); // 00:10
    expect(canSendAt(new Date("2026-12-22T06:00:00Z"), "America/New_York")).toBe(false);
  });
});

describe("retryAt", () => {
  it("backs off to eight hours and spans a weekend", () => {
    const start = new Date("2026-12-22T08:00:00Z");
    const hours = (attempt: number) => (retryAt(start, attempt).getTime() - start.getTime()) / 3_600_000;
    expect([hours(1), hours(2), hours(6), hours(12)]).toEqual([0.25, 0.5, 8, 8]);
    let total = 0;
    for (let n = 1; n < MAX_DELIVERY_ATTEMPTS; n += 1) total += hours(n);
    expect(total).toBeGreaterThan(48);
  });
});
