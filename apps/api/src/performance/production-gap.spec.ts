import { localDayOf } from "../telemetry/connectors/site-time";
import { coversDaylight, daylight, missingEnergyShare } from "./production-gap";

const LAT = 32.08;
const LON = 34.9;
const WINTER = "2026-12-21";
const SUMMER = "2026-06-21";

const localDay = (date: string, timeZone = "Asia/Jerusalem") => localDayOf(new Date(`${date}T10:00:00Z`), timeZone);

/** Quarter-hour readings for the UTC day, nights included, as SolarEdge reports them. */
const quarters = (date: string, keep: (hour: number) => boolean = () => true) =>
  Array.from({ length: 96 }, (_, i) => i / 4)
    .filter(keep)
    .map((hour) => ({ timestamp: new Date(Date.parse(`${date}T00:00:00Z`) + hour * 3_600_000), intervalMinutes: 15 }));
const without = (...holes: Array<[number, number]>) => (hour: number) => !holes.some(([from, to]) => hour >= from && hour < to);

describe("missingEnergyShare", () => {
  const window = daylight(localDay(WINTER), LAT, LON)!;
  const share = (keep?: (hour: number) => boolean) => missingEnergyShare(quarters(WINTER, keep), window);

  it("is zero for a covered day, whatever the order, and ignores missing nights", () => {
    expect(share()).toBe(0);
    expect(missingEnergyShare(quarters(WINTER).reverse(), window)).toBe(0);
    expect(share((hour) => hour >= 5 && hour < 14)).toBe(0);
  });

  it("weighs an hour at noon more than one in the morning", () => {
    expect(share(without([9, 10]))).toBeCloseTo(0.156, 2);
    expect(share(without([6, 7]))).toBeLessThan(0.1);
  });

  it("adds up separate holes", () => {
    const one = share(without([8, 8.5]));
    const other = share(without([10, 10.5]));
    expect(share(without([8, 8.5], [10, 10.5]))).toBeCloseTo(one + other, 9);
  });

  it("counts readings that start late, stop early or are absent", () => {
    expect(share((hour) => hour >= 9.5)).toBeGreaterThan(0.4);
    expect(share((hour) => hour < 9.5)).toBeGreaterThan(0.4);
    expect(missingEnergyShare([], window)).toBeGreaterThan(0.9);
  });

  it("does not count overlapping readings twice", () => {
    const long = { timestamp: new Date(`${WINTER}T05:00:00Z`), intervalMinutes: 600 };
    expect(missingEnergyShare([long, ...quarters(WINTER, without([9, 10]))], window)).toBe(0);
  });
});

describe("coversDaylight", () => {
  const covers = (date: string, keep?: (hour: number) => boolean) => coversDaylight(quarters(date, keep), localDay(date), LAT, LON);

  it("accepts a full day and one missing quarter-hour", () => {
    for (const date of [WINTER, SUMMER]) {
      expect(covers(date)).toBe(true);
      expect(covers(date, without([9.5, 9.75]))).toBe(true);
    }
  });

  it("rejects several short holes, none longer than an hour", () => {
    for (const date of [WINTER, SUMMER]) {
      expect(covers(date, without([8, 9], [10, 11]))).toBe(false);
      expect(covers(date, without([7, 7.75], [8, 8.75], [9, 9.75]))).toBe(false);
      expect(covers(date, (hour) => (hour * 4) % 2 === 0)).toBe(false);
    }
  });

  it("rejects a day with full nights and only the first daylight hours", () => {
    expect(covers(WINTER, without([7, 14.5]))).toBe(false);
  });

  it("rejects a day without daylight", () => {
    expect(coversDaylight(quarters(WINTER), localDay(WINTER, "UTC"), 75, 20)).toBe(false);
  });
});

describe("daylight", () => {
  const minutesFrom = (actual: Date, iso: string) => Math.abs(actual.getTime() - Date.parse(iso)) / 60_000;

  it("finds sunrise and sunset (Petah Tikva, winter and summer)", () => {
    // 06:36/16:39 (UTC+2) and 05:35/19:50 (UTC+3).
    const winter = daylight(localDay(WINTER), LAT, LON)!;
    expect(minutesFrom(winter.sunrise, "2026-12-21T04:36:00Z")).toBeLessThan(10);
    expect(minutesFrom(winter.sunset, "2026-12-21T14:39:00Z")).toBeLessThan(10);
    const summer = daylight(localDay(SUMMER), LAT, LON)!;
    expect(minutesFrom(summer.sunrise, "2026-06-21T02:35:00Z")).toBeLessThan(10);
    expect(minutesFrom(summer.sunset, "2026-06-21T16:50:00Z")).toBeLessThan(10);
  });

  it("stays inside the local day across the date line", () => {
    // Samoa: UTC+13 at longitude -172.
    const day = localDay(WINTER, "Pacific/Apia");
    const sun = daylight(day, -13.8, -172)!;
    expect(sun.sunrise.getTime()).toBeGreaterThan(day.start.getTime());
    expect(sun.sunset.getTime()).toBeLessThan(day.end.getTime());
  });

  it("is null in the polar night", () => {
    expect(daylight(localDay(WINTER, "UTC"), 75, 20)).toBeNull();
  });
});
