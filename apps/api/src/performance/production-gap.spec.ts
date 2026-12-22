import { daylightWindow, longestGapMinutes } from "./production-gap";

const reading = (hour: number) => ({ timestamp: new Date(Date.UTC(2026, 11, 21, hour)), intervalMinutes: 60 });
const window = { start: new Date("2026-12-21T06:00:00Z"), end: new Date("2026-12-21T14:00:00Z") };
const day = (skip: (hour: number) => boolean = () => false) =>
  Array.from({ length: 24 }, (_, h) => h).filter((h) => !skip(h)).map(reading);

describe("longestGapMinutes", () => {
  it("is zero for a fully covered window, whatever the order", () => {
    expect(longestGapMinutes(day().reverse(), window)).toBe(0);
  });

  it("finds missing readings in the middle and at both ends", () => {
    expect(longestGapMinutes(day((h) => h >= 9 && h <= 11), window)).toBe(180);
    expect(longestGapMinutes(day((h) => h >= 11), window)).toBe(180); // stopped uploading
    expect(longestGapMinutes(day((h) => h < 8), window)).toBe(120); // started late
    expect(longestGapMinutes([], window)).toBe(480);
  });

  it("ignores missing nights", () => {
    expect(longestGapMinutes(day((h) => h < 6 || h >= 14), window)).toBe(0);
  });
});

describe("daylightWindow", () => {
  const minutesFrom = (actual: Date, iso: string) => Math.abs(actual.getTime() - Date.parse(iso)) / 60_000;

  it("is sunrise + 1 h to sunset - 1 h (Petah Tikva, winter and summer)", () => {
    // Sunrise/sunset: 06:36/16:39 (UTC+2) and 05:35/19:50 (UTC+3).
    const winter = daylightWindow("2026-12-21", 32.08, 34.9)!;
    expect(minutesFrom(winter.start, "2026-12-21T05:36:00Z")).toBeLessThan(10);
    expect(minutesFrom(winter.end, "2026-12-21T13:39:00Z")).toBeLessThan(10);
    const summer = daylightWindow("2026-06-21", 32.08, 34.9)!;
    expect(minutesFrom(summer.start, "2026-06-21T03:35:00Z")).toBeLessThan(10);
    expect(minutesFrom(summer.end, "2026-06-21T15:50:00Z")).toBeLessThan(10);
  });

  it("is null in the polar night", () => {
    expect(daylightWindow("2026-12-21", 75, 20)).toBeNull();
  });
});
