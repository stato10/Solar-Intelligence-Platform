import type { ConfigService } from "@nestjs/config";
import { mergeCamsIrradiance, PeriodWeatherOrchestratorService } from "./period-weather-orchestrator.service";
import type { CamsHour } from "../adapters/cams-irradiance";
import type { CamsIrradianceService } from "../adapters/cams-irradiance.service";
import type { OpenMeteoPeriodWeatherProvider } from "../adapters/open-meteo-period-weather.provider";
import type { PeriodWeatherHour, PeriodWeatherInput } from "../contracts/period-weather-provider.interface";
import { summarizeDaylightWeather } from "../../../data-ingestion/period-weather";

const INPUT: PeriodWeatherInput = {
  latitude: 32.0889,
  longitude: 34.8864,
  date: "2026-12-13",
  timezone: "Asia/Jerusalem",
  tilt: 20,
  azimuth: 180
};

/** Open-Meteo hours 00:00-23:00 local; daylight 08:00-16:00 (UTC 06-14). */
function openMeteoHours(gti: (h: number) => number | null = (h) => 400 + h): PeriodWeatherHour[] {
  return Array.from({ length: 24 }, (_, h) => {
    const day = h >= 8 && h <= 16;
    return {
      time: `2026-12-13T${String(h).padStart(2, "0")}:00`,
      cloudCoverPercent: 20,
      temperatureC: 18,
      ghi: day ? 300 : 0,
      gti: day ? gti(h) : 0
    };
  });
}

/** CAMS UTC hours covering the local day (22:00 UTC on 12 Dec to 22:00 UTC on 13 Dec). */
function camsHours(skipUtcHour?: number): CamsHour[] {
  const start = Date.parse("2026-12-12T22:00:00Z");
  return Array.from({ length: 24 }, (_, i) => {
    const s = new Date(start + i * 3_600_000);
    const utcHour = s.getUTCHours();
    const day = utcHour >= 5 && utcHour <= 13; // ends 08:00-16:00 local
    const missing = utcHour === skipUtcHour;
    return {
      start: s,
      end: new Date(s.getTime() + 3_600_000),
      toa: day ? 700 : 0,
      ghi: missing ? null : day ? 350 : 0,
      dhi: missing ? null : day ? 100 : 0,
      bni: missing ? null : day ? 450 : 0
    };
  });
}

function setup(options: {
  source?: string;
  cached?: CamsHour[] | null;
  enabled?: boolean;
  hours?: PeriodWeatherHour[];
  pending?: boolean;
}) {
  const requested: unknown[] = [];
  const cams = {
    enabled: options.enabled ?? true,
    cached: () => options.cached ?? null,
    request: (r: unknown) => {
      requested.push(r);
      return options.pending ?? true;
    }
  } as unknown as CamsIrradianceService;
  const openMeteo = { getDay: async () => options.hours ?? openMeteoHours() } as unknown as OpenMeteoPeriodWeatherProvider;
  const config = { get: (key: string) => (key === "app.periodIrradianceSource" ? options.source : undefined) } as unknown as ConfigService;
  return { orchestrator: new PeriodWeatherOrchestratorService(config, openMeteo, cams), requested };
}

describe("PeriodWeatherOrchestratorService (ADR-0013)", () => {
  it("open_meteo mode: a complete Open-Meteo day is used as is and CAMS is not asked", async () => {
    const { orchestrator, requested } = setup({});
    const hours = await orchestrator.getDay(INPUT);
    expect(hours.every((h) => h.irradianceSource === undefined && !h.provisional)).toBe(true);
    expect(requested).toHaveLength(0);
  });

  it("open_meteo mode: a daylight GTI gap queues CAMS, and cached CAMS fills it next time", async () => {
    const gap = openMeteoHours((h) => (h === 11 ? null : 400));
    const first = setup({ hours: gap });
    expect(summarizeDaylightWeather(await first.orchestrator.getDay(INPUT))?.effectiveIrradiationKwhM2).toBeNull();
    expect(first.requested).toEqual([{ latitude: INPUT.latitude, longitude: INPUT.longitude, date: INPUT.date, timezone: INPUT.timezone }]);

    const second = setup({ hours: gap, cached: camsHours() });
    const merged = await second.orchestrator.getDay(INPUT);
    const summary = summarizeDaylightWeather(merged);
    expect(summary?.irradianceSource).toBe("cams");
    expect(summary?.effectiveIrradiationKwhM2).toBeGreaterThan(0);
    // Temperature and cloud cover stay Open-Meteo's.
    expect(merged.find((h) => h.time === "2026-12-13T12:00")).toMatchObject({ temperatureC: 18, cloudCoverPercent: 20, ghi: 350 });
  });

  it("cams mode: uses cached CAMS irradiance even when Open-Meteo is complete", async () => {
    const { orchestrator, requested } = setup({ source: "cams", cached: camsHours() });
    const summary = summarizeDaylightWeather(await orchestrator.getDay(INPUT));
    expect(summary?.irradianceSource).toBe("cams");
    expect(requested).toHaveLength(0);
  });

  it("cams mode: without a cached day, queues a job and marks Open-Meteo's day provisional", async () => {
    const { orchestrator, requested } = setup({ source: "cams" });
    const hours = await orchestrator.getDay(INPUT);
    expect(requested).toHaveLength(1);
    expect(hours.every((h) => h.provisional)).toBe(true);
  });

  it("cams mode: a day with no pending job (failed, out of budget) is final, not provisional", async () => {
    const { orchestrator } = setup({ source: "cams", pending: false });
    expect((await orchestrator.getDay(INPUT)).some((h) => h.provisional)).toBe(false);
  });

  it("falls back to Open-Meteo when CAMS misses a daylight hour", async () => {
    const { orchestrator } = setup({ source: "cams", cached: camsHours(9) });
    const hours = await orchestrator.getDay(INPUT);
    expect(hours.every((h) => h.irradianceSource === undefined && !h.provisional)).toBe(true);
  });

  it("leaves Open-Meteo alone when CAMS is off or the plane is unknown", async () => {
    const off = setup({ source: "cams", enabled: false });
    expect((await off.orchestrator.getDay(INPUT)).some((h) => h.provisional)).toBe(false);
    const noPlane = setup({ source: "cams" });
    await noPlane.orchestrator.getDay({ ...INPUT, tilt: undefined, azimuth: undefined });
    expect(noPlane.requested).toHaveLength(0);
  });

  it("an unknown source setting means open_meteo", () => {
    expect(setup({ source: "nonsense" }).orchestrator.preferred).toBe("open_meteo");
  });
});

describe("mergeCamsIrradiance", () => {
  it("needs CAMS for every daylight hour; night hours may be missing", () => {
    const hours = openMeteoHours();
    const cams = [{ time: "2026-12-13T12:00", ghi: 350, gti: 420 }];
    expect(mergeCamsIrradiance(hours, cams)).toBeNull();
    const night = hours.filter((h) => h.ghi === 0);
    expect(mergeCamsIrradiance(night, [])).toBeNull(); // no daylight at all is no day
  });
});
