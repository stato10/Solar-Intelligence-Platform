import type { WeatherHourlyEntry } from "../integrations/providers/contracts/weather-provider.interface";
import { daytimeTemperature } from "./daytime-temperature";

const hour = (time: string, temperature: number, ghi?: number) => ({ time, temperature, ghi }) as WeatherHourlyEntry;

describe("daytimeTemperature (ADR-0019)", () => {
  const hours = [
    hour("2026-07-14T12:00", 50, 900), // yesterday
    hour("2026-07-15T02:00", 20, 0),
    hour("2026-07-15T09:00", 26, 300),
    hour("2026-07-15T12:00", 34, 900),
    hour("2026-07-16T12:00", 10, 900) // tomorrow
  ];

  it("weights the site's local day by radiation, whatever the hour", () => {
    // (26 x 300 + 34 x 900) / 1200 = 32
    expect(daytimeTemperature(hours, "Asia/Jerusalem", new Date("2026-07-15T09:00:00Z"))).toBe(32);
    // 00:30 on the 15th in Israel is still the 14th in UTC.
    expect(daytimeTemperature(hours, "Asia/Jerusalem", new Date("2026-07-14T21:30:00Z"))).toBe(32);
  });

  it("answers null when the day cannot be told or carries no radiation", () => {
    const now = new Date("2026-07-15T09:00:00Z");
    expect(daytimeTemperature(hours, undefined, now)).toBeNull();
    expect(daytimeTemperature(hours, "not/a-zone", now)).toBeNull();
    expect(daytimeTemperature(hours, "UTC", new Date("nonsense"))).toBeNull();
    expect(daytimeTemperature([hour("2026-07-15T12:00", 34)], "UTC", now)).toBeNull();
  });

  it("keeps the same value day and night for OpenWeather, which sends UV but no radiation", () => {
    // The same weather every day: 35 degrees at noon UTC, 27 at 08:00 and 16:00, 20 at night.
    const from = (start: string) =>
      Array.from({ length: 48 }, (_, i) => {
        const time = new Date(Date.parse(start) + i * 3_600_000).toISOString();
        const h = Number(time.slice(11, 13));
        const [temperature, uvIndex] = h === 12 ? [35, 8] : h === 8 || h === 16 ? [27, 4] : [20, 0];
        return { time, temperature, uvIndex } as WeatherHourlyEntry;
      });
    // (35 x 8 + 27 x 4 + 27 x 4) / 16 = 31
    for (const start of ["2026-07-15T06:00:00Z", "2026-07-15T12:00:00Z", "2026-07-15T23:00:00Z"]) {
      const openedAt = new Date(Date.parse(start) + 20 * 60_000);
      expect(daytimeTemperature(from(start), "Asia/Jerusalem", openedAt)).toBe(31);
      expect(daytimeTemperature(from(start), undefined, openedAt)).toBe(31);
    }
  });
});
