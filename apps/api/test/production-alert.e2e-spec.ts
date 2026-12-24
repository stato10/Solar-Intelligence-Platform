import { Test } from "@nestjs/testing";
import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { LossPeriodService } from "../src/dashboard/loss-period.service";
import { SitePerformanceService } from "../src/performance/site-performance.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { shiftLocalDate, startOfLocalDay } from "../src/telemetry/connectors/site-time";

/**
 * Production alert (ADR-0014): readings in, alert out, on a real database.
 * Open-Meteo is stubbed at the fetch level: every day is clear, 10 daylight
 * hours at 500 W/m² on the panels, so a 5 kW system should make 19.854 kWh.
 */
const run = `alert${Date.now().toString(36)}`;
const TZ = "Asia/Jerusalem";
const TODAY = "2026-12-22";
const NOW = new Date("2026-12-22T08:00:00Z");
const HEALTHY_KWH = 5 * 4.76 * 0.97 * 0.86;

function weatherBody(date: string): string {
  const hours = Array.from({ length: 24 }, (_, h) => h);
  const daylight = (h: number) => h >= 7 && h <= 16;
  return JSON.stringify({
    hourly: {
      time: hours.map((h) => `${date}T${String(h).padStart(2, "0")}:00`),
      shortwave_radiation: hours.map((h) => (daylight(h) ? 400 : 0)),
      global_tilted_irradiance: hours.map((h) => (daylight(h) ? 500 : 0)),
      cloud_cover: hours.map(() => 10),
      temperature_2m: hours.map(() => 22)
    }
  });
}

describe("Production alert (e2e)", () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;
  let performance: SitePerformanceService;
  let owner: string;
  let other: string;
  let siteId: string;
  let weatherCalls = 0;
  const realFetch = global.fetch;

  async function register(name: string): Promise<string> {
    const res = await http
      .post("/api/v1/auth/register")
      .send({ email: `${name}.${run}@e2e.test`, password: "Sup3rSecret!pw", fullName: `E2E ${name}` })
      .expect(201);
    return res.body.data.accessToken;
  }

  const monitoring = async (token = owner, status = 200) =>
    (await http.get(`/api/v1/performance/sites/${siteId}/alert`).set("authorization", `Bearer ${token}`).expect(status)).body.data;

  /** Hourly readings for one local day (24 h, nights as zero), scaled to `share` of a healthy day. */
  async function setDay(date: string, share: number, missingHours: number[] = []) {
    const start = startOfLocalDay(date, TZ).getTime();
    await prisma.telemetryReading.deleteMany({
      where: { siteId, timestamp: { gte: new Date(start), lt: new Date(start + 86_400_000) } }
    });
    await prisma.telemetryReading.createMany({
      data: Array.from({ length: 24 }, (_, h) => h)
        .filter((h) => !missingHours.includes(h))
        .map((h) => ({
          siteId,
          timestamp: new Date(start + h * 3_600_000),
          productionWh: h >= 7 && h <= 16 ? HEALTHY_KWH * 100 * share : 0,
          intervalMinutes: 60,
          source: "solaredge" as const
        }))
    });
  }

  beforeAll(async () => {
    global.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.includes("open-meteo.com")) return realFetch(input, init);
      weatherCalls += 1;
      return new Response(weatherBody(new URL(url).searchParams.get("start_date") as string), { status: 200 });
    }) as typeof fetch;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
    performance = app.get(SitePerformanceService);
    owner = await register("owner");
    other = await register("other");
    const site = await http
      .post("/api/v1/sites")
      .set("authorization", `Bearer ${owner}`)
      .send({ siteName: "Alert roof", address: "1 Test St", latitude: 32.08, longitude: 34.78, timezone: TZ })
      .expect(201);
    siteId = site.body.data.id;
    await prisma.solarSystem.create({
      data: { siteId, systemSizeKw: 5, tilt: 20, azimuth: 180, panelWattage: 400, panelEfficiency: 21 }
    });
  });

  afterAll(async () => {
    global.fetch = realFetch;
    if (!app) return;
    await prisma.user.deleteMany({ where: { email: { endsWith: `.${run}@e2e.test` } } });
    await app.close();
  });

  it("is owner-only and says when no inverter is connected", async () => {
    await http.get(`/api/v1/performance/sites/${siteId}/alert`).expect(401);
    await monitoring(other, 404);
    expect(await monitoring()).toEqual({ siteId, status: "not_connected", lastMeasuredDate: null, measuredDays: 0, alert: null });
  });

  it("measures past days and opens an alert with the owner's money", async () => {
    await prisma.inverterConnection.create({
      data: { siteId, vendor: "solaredge", externalSystemId: "1", apiKeyEncrypted: "x", status: "active", lastSyncAt: NOW }
    });
    expect((await monitoring()).status).toBe("waiting_for_data");
    expect(await performance.findMonitoredSiteIds()).toContain(siteId);

    await setDay("2026-12-09", 1);
    await performance.evaluateSite(siteId, new Date("2026-12-10T08:00:00Z"));
    expect(await monitoring()).toMatchObject({ status: "learning", measuredDays: 1, alert: null });

    for (let back = 28; back >= 2; back -= 1) await setDay(shiftLocalDate(TODAY, -back), 1);
    await setDay("2026-12-20", 0.8);
    await setDay("2026-12-21", 0.8);
    // History fills ten days per run.
    for (let i = 0; i < 3; i += 1) await performance.evaluateSite(siteId, NOW);

    const noTariff = await monitoring();
    expect(noTariff).toMatchObject({ status: "active", measuredDays: 28, lastMeasuredDate: "2026-12-21" });
    expect(noTariff.alert).toMatchObject({
      kind: "single_day_drop", severity: "moderate", since: "2026-12-20", evidenceDays: 2, expectedKwh: 19.9, actualKwh: 15.9, lostKwh: 4, money: null
    });

    await prisma.tariff.create({
      data: { siteId, selfConsumptionRate: 0.6, exportRate: 0.2, selfUsePercent: 70, currency: "ILS", effectiveFrom: NOW }
    });
    // 4 kWh x (0.7 x 0.6 + 0.3 x 0.2) = 1.92
    expect((await monitoring()).alert.money).toEqual({ currency: "ILS", perDay: 1.92, perMonth: 57.6, selfUsePercent: 70, selfUseSource: "owner" });
  });

  it("does not duplicate the alert or refetch weather on the next run", async () => {
    const before = weatherCalls;
    await performance.evaluateSite(siteId, NOW);
    expect(weatherCalls).toBe(before);
    expect(await prisma.productionAlert.count({ where: { siteId } })).toBe(1);
  });

  it("resolves the alert when late readings show the day was fine", async () => {
    await setDay("2026-12-21", 1);
    await performance.evaluateSite(siteId, NOW);
    expect((await monitoring()).alert).toBeNull();
    const closed = await prisma.productionAlert.findFirstOrThrow({ where: { siteId } });
    expect(closed.resolvedAt).not.toBeNull();
    expect(closed.openKey).toBeNull();
  });

  it("does not call a hole in the readings a production drop", async () => {
    await setDay("2026-12-21", 1, [11, 12, 13]);
    await performance.evaluateSite(siteId, NOW);
    const view = await monitoring();
    expect(view.alert).toBeNull();
    expect(view.lastMeasuredDate).toBe("2026-12-20");
    // The day before was low, and one low day is only being checked.
    expect(view.status).toBe("checking");
  });

  it("does not call several short holes a production drop", async () => {
    await setDay("2026-12-21", 1, [10, 12]);
    await performance.evaluateSite(siteId, NOW);
    expect((await monitoring()).alert).toBeNull();
    expect((await monitoring()).lastMeasuredDate).toBe("2026-12-20");
    const system = { systemSizeKw: 5, lossPercent: 14, tilt: 20, azimuth: 180 };
    // The loss card uses the same rule.
    expect(await app.get(LossPeriodService).forSite(siteId, system, NOW)).toBeNull();
  });

  it("does not call a day that stopped uploading a production drop", async () => {
    await setDay("2026-12-21", 1, [13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23]);
    await performance.evaluateSite(siteId, NOW);
    expect((await monitoring()).alert).toBeNull();
  });

  it("ignores readings of an earlier simulated inverter", async () => {
    const date = shiftLocalDate(TODAY, -40);
    await setDay(date, 1);
    const start = startOfLocalDay(date, TZ);
    await prisma.telemetryReading.updateMany({
      where: { siteId, timestamp: { gte: start, lt: new Date(start.getTime() + 86_400_000) } },
      data: { source: "mock" }
    });
    // The next local day rebuilds the list of days to fill.
    await performance.evaluateSite(siteId, new Date("2026-12-23T08:00:00Z"));
    expect(await prisma.siteDayPerformance.count({ where: { siteId, date: new Date(`${date}T00:00:00Z`) } })).toBe(0);
  });

  it("starts over when the owner corrects the system size", async () => {
    await setDay("2026-12-21", 0.8);
    await performance.evaluateSite(siteId, NOW);
    expect((await monitoring()).alert).not.toBeNull();
    // The site really has 4 kW: 0.8 of a 5 kW day is its healthy level that day.
    for (let back = 28; back >= 2; back -= 1) await setDay(shiftLocalDate(TODAY, -back), 0.8);
    await prisma.solarSystem.updateMany({ where: { siteId }, data: { systemSizeKw: 4 } });
    await performance.evaluateSite(siteId, NOW);
    expect((await monitoring()).alert).toBeNull();
  });

  it("closes a drop that last year's days show to be the season", async () => {
    await setDay("2026-12-21", 0.8 * 0.82);
    await performance.evaluateSite(siteId, NOW);
    const { modelKey } = await prisma.siteDayPerformance.findFirstOrThrow({ where: { siteId }, orderBy: { date: "desc" } });
    await prisma.siteDayPerformance.deleteMany({ where: { siteId } });
    const rows = (yearsBack: number) =>
      Array.from({ length: 104 }, (_, i) => i + 2).map((back) => ({
        siteId, date: new Date(`${shiftLocalDate(TODAY, -back - 365 * yearsBack)}T00:00:00Z`), modelKey, cloudCoverPercent: 10,
        weatherAdjustedKwh: 16, actualKwh: back <= 15 ? 16 * 0.82 : 16, irradianceSource: "open_meteo" as const
      }));
    await prisma.siteDayPerformance.createMany({ data: rows(0) });
    await performance.evaluateSite(siteId, NOW);
    expect((await monitoring()).alert).toMatchObject({ kind: "persistent_underperformance" });

    await prisma.siteDayPerformance.createMany({ data: rows(1) });
    await performance.evaluateSite(siteId, NOW);
    expect((await monitoring())).toMatchObject({ status: "active", alert: null });
  });

  it("never alerts from the simulated vendor", async () => {
    await prisma.inverterConnection.update({ where: { siteId }, data: { vendor: "mock" } });
    expect(await performance.findMonitoredSiteIds()).not.toContain(siteId);
    expect((await monitoring()).status).toBe("not_connected");
  });
});
