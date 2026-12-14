import { effectiveHourKwhM2, summarizeDaylightWeather, weatherAdjustedDayKwh } from "./period-weather";
import {
  needsArchive,
  OpenMeteoPeriodWeatherProvider,
  toPeriodWeatherHours
} from "../integrations/providers/adapters/open-meteo-period-weather.provider";
import { toSouthBasedAzimuth } from "../integrations/providers/common/panel-orientation";
import type { ConfigService } from "@nestjs/config";
import type { PeriodWeatherHour } from "../integrations/providers/contracts/period-weather-provider.interface";

const hour = (h: number, ghi: number | null, cloud: number | null, temp: number | null): PeriodWeatherHour => ({
  time: `2026-12-13T${String(h).padStart(2, "0")}:00`,
  ghi,
  cloudCoverPercent: cloud,
  temperatureC: temp,
  // Plane irradiance: 20 % above GHI for a south-facing tilt in winter.
  gti: ghi === null ? null : ghi * 1.2
});

const effective = (rows: PeriodWeatherHour[]) =>
  rows.filter((h) => (h.ghi ?? 0) > 0).reduce((sum, h) => sum + effectiveHourKwhM2(h.gti as number, h.temperatureC as number), 0);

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
    expect(summarizeDaylightWeather(DAY)).toEqual({
      cloudCoverPercent: 175000 / 3000,
      maxTemperatureC: 21,
      daylightHours: 8,
      effectiveIrradiationKwhM2: effective(DAY)
    });
  });

  it("sums temperature-corrected plane irradiation over daylight", () => {
    // 3.6 kWh/m² on the plane; hot cells lose a little, so slightly less.
    const h = summarizeDaylightWeather(DAY)?.effectiveIrradiationKwhM2 as number;
    expect(h).toBeLessThan(3.6);
    expect(h).toBeGreaterThan(3.4);
  });

  it("keeps the day but has no plane irradiation when an hour lacks it", () => {
    const summary = summarizeDaylightWeather(DAY.map((h, i) => (i === 4 ? { ...h, gti: null } : h)));
    expect(summary).toMatchObject({ daylightHours: 8, effectiveIrradiationKwhM2: null });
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
    ).toEqual([{ time: "2026-12-13T10:00", cloudCoverPercent: null, temperatureC: 18.5, ghi: null, gti: null }]);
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

describe("effectiveHourKwhM2", () => {
  it("applies -0.4 %/°C on the cell temperature (ambient + 0.03 x irradiance)", () => {
    expect(effectiveHourKwhM2(1000, 25)).toBeCloseTo(1 * (1 - 0.004 * 30), 12);
    // Cold cells gain, as in PVGIS.
    expect(effectiveHourKwhM2(100, 0)).toBeCloseTo(0.1 * (1 + 0.004 * 22), 12);
  });
});

describe("weatherAdjustedDayKwh", () => {
  it("is capacity x irradiation x (1 - reflection) x (1 - losses)", () => {
    expect(weatherAdjustedDayKwh({ systemSizeKw: 10, lossPercent: 14, effectiveIrradiationKwhM2: 4 })).toBeCloseTo(34.4 * 0.97, 12);
  });

  it.each([
    { systemSizeKw: 10, lossPercent: 14, effectiveIrradiationKwhM2: null },
    { systemSizeKw: 10, lossPercent: 14, effectiveIrradiationKwhM2: Number.NaN },
    { systemSizeKw: 0, lossPercent: 14, effectiveIrradiationKwhM2: 4 },
    { systemSizeKw: 10, lossPercent: 100, effectiveIrradiationKwhM2: 4 },
    { systemSizeKw: 10, lossPercent: -1, effectiveIrradiationKwhM2: 4 }
  ])("is null for %j", (input) => {
    expect(weatherAdjustedDayKwh(input)).toBeNull();
  });
});

describe("toSouthBasedAzimuth", () => {
  it("maps azimuth from north to Open-Meteo's south-based convention", () => {
    expect(toSouthBasedAzimuth(180)).toBe(0);
    expect(toSouthBasedAzimuth(90)).toBe(-90);
    expect(toSouthBasedAzimuth(270)).toBe(90);
    expect(toSouthBasedAzimuth(0)).toBe(-180);
  });
});

describe("OpenMeteoPeriodWeatherProvider", () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  const body = (gti: number | null) =>
    JSON.stringify({
      hourly: {
        time: ["2026-12-13T11:00", "2026-12-13T12:00"],
        shortwave_radiation: [500, 0],
        global_tilted_irradiance: [gti, 0],
        cloud_cover: [10, 10],
        temperature_2m: [20, 18]
      }
    });
  const provider = () => new OpenMeteoPeriodWeatherProvider({ get: () => undefined } as unknown as ConfigService);
  const input = { latitude: 32.08, longitude: 34.9, date: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10), timezone: "Asia/Jerusalem", tilt: 20, azimuth: 180 };

  it("falls back to the archive when the forecast host fails", async () => {
    const urls: string[] = [];
    global.fetch = (async (url: string | URL | Request) => {
      urls.push(String(url));
      return String(url).includes("/v1/forecast") ? new Response("forbidden", { status: 403 }) : new Response(body(600), { status: 200 });
    }) as typeof fetch;
    const hours = await provider().getDay(input);
    expect(hours[0]).toMatchObject({ ghi: 500, gti: 600 });
    expect(urls.map((u) => new URL(u).pathname)).toEqual(["/v1/forecast", "/v1/archive"]);
    expect(new URL(urls[1]).searchParams.get("azimuth")).toBe("0");
  });

  it("falls back to the archive when the forecast leaves a daylight value empty", async () => {
    const urls: string[] = [];
    global.fetch = (async (url: string | URL | Request) => {
      urls.push(String(url));
      return new Response(body(String(url).includes("/v1/forecast") ? null : 600), { status: 200 });
    }) as typeof fetch;
    expect((await provider().getDay(input))[0].gti).toBe(600);
    expect(urls).toHaveLength(2);
  });

  it("keeps an incomplete forecast when the archive also fails", async () => {
    global.fetch = (async (url: string | URL | Request) =>
      String(url).includes("/v1/forecast")
        ? new Response(body(null), { status: 200 })
        : new Response("rate limited", { status: 429 })) as typeof fetch;
    expect((await provider().getDay(input))[0]).toMatchObject({ ghi: 500, gti: null });
  });

  it("gives the archive only what is left of the time budget", async () => {
    const timeouts: number[] = [];
    const slow = new OpenMeteoPeriodWeatherProvider({ get: () => undefined } as unknown as ConfigService);
    global.fetch = (async (url: string | URL | Request) => {
      if (String(url).includes("/v1/forecast")) {
        await new Promise((resolve) => setTimeout(resolve, 60));
        return new Response("forbidden", { status: 403 });
      }
      return new Response(body(600), { status: 200 });
    }) as typeof fetch;
    const spy = jest.spyOn(slow as unknown as { getJson: (...a: unknown[]) => Promise<unknown> }, "getJson");
    await slow.getDay(input, { timeoutMs: 1000 });
    for (const call of spy.mock.calls) timeouts.push((call[2] as { timeoutMs: number }).timeoutMs);
    expect(timeouts[0]).toBe(1000);
    expect(timeouts[1]).toBeLessThanOrEqual(940);
  });

  it("uses only the forecast when it is complete", async () => {
    const urls: string[] = [];
    global.fetch = (async (url: string | URL | Request) => {
      urls.push(String(url));
      return new Response(body(600), { status: 200 });
    }) as typeof fetch;
    await provider().getDay(input);
    expect(urls).toHaveLength(1);
  });
});
