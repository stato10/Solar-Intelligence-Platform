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
});
