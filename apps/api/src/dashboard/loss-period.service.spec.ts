import { LossPeriodService } from "./loss-period.service";
import type { PrismaService } from "../prisma/prisma.service";
import type { PeriodWeatherHour, PeriodWeatherProvider } from "../integrations/providers/contracts/period-weather-provider.interface";

const NOW = new Date("2026-12-14T08:00:00Z");
const SYSTEM = { systemSizeKw: 10, lossPercent: 14, tilt: 20, azimuth: 180 };

function day(provisional: boolean): PeriodWeatherHour[] {
  return Array.from({ length: 24 }, (_, h) => {
    const light = h >= 8 && h <= 16;
    return {
      time: `2026-12-13T${String(h).padStart(2, "0")}:00`,
      cloudCoverPercent: 10,
      temperatureC: 18,
      ghi: light ? 400 : 0,
      gti: light ? 500 : 0,
      ...(provisional ? { provisional: true } : {})
    };
  });
}

function setup(answers: PeriodWeatherHour[][]) {
  let calls = 0;
  const weather: PeriodWeatherProvider = { getDay: async () => answers[Math.min(calls++, answers.length - 1)] };
  const prisma = {
    site: {
      findUnique: async () => ({
        latitude: 32.0889,
        longitude: 34.8864,
        timezone: "Asia/Jerusalem",
        inverterConnection: { status: "active", vendor: "pvoutput", lastSyncAt: new Date("2026-12-14T07:00:00Z") }
      })
    },
    telemetryReading: {
      findMany: async () => [{ timestamp: new Date("2026-12-12T22:00:00Z"), productionWh: 30_000, intervalMinutes: 1440 }]
    }
  } as unknown as PrismaService;
  return { service: new LossPeriodService(prisma, weather), calls: () => calls };
}

describe("LossPeriodService weather cache (ADR-0013)", () => {
  it("caches a final day", async () => {
    const { service, calls } = setup([day(false)]);
    expect(await service.forSite("s1", SYSTEM, NOW)).not.toBeNull();
    await service.forSite("s1", SYSTEM, NOW);
    expect(calls()).toBe(1);
  });

  it("does not cache a provisional day, so the CAMS answer is picked up later", async () => {
    const { service, calls } = setup([day(true), day(false)]);
    expect(await service.forSite("s1", SYSTEM, NOW)).not.toBeNull();
    await service.forSite("s1", SYSTEM, NOW);
    await service.forSite("s1", SYSTEM, NOW);
    expect(calls()).toBe(2);
  });
});
