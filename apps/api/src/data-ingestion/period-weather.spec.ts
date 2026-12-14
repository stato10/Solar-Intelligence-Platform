import { summarizeDaylightWeather } from "./period-weather";
import { needsArchive, toPeriodWeatherHours } from "../integrations/providers/adapters/open-meteo-period-weather.provider";
import type { PeriodWeatherHour } from "../integrations/providers/contracts/period-weather-provider.interface";

const hour = (h: number, ghi: number | null, cloud: number | null, temp: number | null): PeriodWeatherHour => ({
  time: `2026-12-13T${String(h).padStart(2, "0")}:00`,
  ghi,
  cloudCoverPercent: cloud,
  temperatureC: temp
});

// Night 0 W/m², eight daylight hours.
const DAY: PeriodWeatherHour[] = [
  hour(5, 0, 100, 10),
  hour(7, 100, 0, 12),
  hour(8, 300, 0, 14),
  hour(9, 500, 50, 16),
  hour(10, 600, 50, 18),
  hour(11, 600, 50, 19),
  hour(12, 500, 100, 20),
  hour(13, 300, 100, 21),
  hour(14, 100, 100, 17),
  hour(20, 0, 0, 9)
];

describe("summarizeDaylightWeather", () => {
  it("weights cloud cover by radiation and takes the daylight maximum temperature", () => {
    // (0*400 + 50*1700 + 100*900) / 3000 = 58.33
    expect(summarizeDaylightWeather(DAY)).toEqual({ cloudCoverPercent: 175000 / 3000, maxTemperatureC: 21, daylightHours: 8 });
  });

  it("ignores night hours, even cloudy ones", () => {
    const night = DAY.map((h) => (h.ghi === 0 ? { ...h, cloudCoverPercent: 100, temperatureC: 40 } : h));
    expect(summarizeDaylightWeather(night)).toEqual(summarizeDaylightWeather(DAY));
  });

  it("returns null when a daylight value is missing instead of filling it in", () => {
    expect(summarizeDaylightWeather(DAY.map((h, i) => (i === 4 ? { ...h, cloudCoverPercent: null } : h)))).toBeNull();
    expect(summarizeDaylightWeather(DAY.map((h, i) => (i === 4 ? { ...h, ghi: null } : h)))).toBeNull();
  });

  it("returns null for fewer than 6 daylight hours", () => {
    expect(summarizeDaylightWeather(DAY.slice(0, 6))).toBeNull();
  });
});

describe("toPeriodWeatherHours", () => {
  it("keeps missing provider values as null", () => {
    expect(
      toPeriodWeatherHours({
        hourly: { time: ["2026-12-13T10:00"], cloud_cover: [null], temperature_2m: [18.5], shortwave_radiation: [Number.NaN] }
      })
    ).toEqual([{ time: "2026-12-13T10:00", cloudCoverPercent: null, temperatureC: 18.5, ghi: null }]);
    expect(toPeriodWeatherHours({})).toEqual([]);
  });
});

describe("needsArchive", () => {
  const now = new Date("2026-12-14T08:00:00Z");
  it("uses the forecast API for recent days and the archive for older ones", () => {
    expect(needsArchive("2026-12-13", now)).toBe(false);
    expect(needsArchive("2026-09-16", now)).toBe(false);
    expect(needsArchive("2026-09-14", now)).toBe(true);
  });
});
