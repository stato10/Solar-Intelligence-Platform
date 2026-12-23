import { Test } from "@nestjs/testing";
import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/prisma/prisma.service";
import { LossPeriodService } from "../src/dashboard/loss-period.service";
import { lastCompleteLocalDay } from "../src/dashboard/loss-period";

/**
 * PVOutput telemetry and the measured day for the loss split (ADR-0011).
 * pvoutput.org and Open-Meteo are stubbed at the fetch level.
 */
const run = `pvo${Date.now().toString(36)}`;
const PASSWORD = "Sup3rSecret!pw";
const TZ = "Asia/Jerusalem";

// Yesterday, local: a 5-minute history from 07:00 to 16:55 (120 records).
const day = lastCompleteLocalDay(new Date(), TZ);
const compact = day.date.replace(/-/g, "");
function history(skip: (index: number) => boolean): string {
  const records: string[] = [];
  for (let i = 0; i < 120; i += 1) {
    if (skip(i)) continue;
    const minutes = 7 * 60 + i * 5;
    const time = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    records.push(`${compact},${time},${(i + 1) * 100},0,0,0,0,NaN,NaN,NaN,NaN`);
  }
  return records.join(";");
}

// Hourly weather for the day: daylight 07:00-16:00 (10 hours), 20 % cloud,
// 500 W/m² on the panel plane.
function weatherBody(): string {
  const time: string[] = [];
  const ghi: number[] = [];
  for (let h = 0; h < 24; h += 1) {
    time.push(`${day.date}T${String(h).padStart(2, "0")}:00`);
    ghi.push(h >= 7 && h <= 16 ? 400 : 0);
  }
  return JSON.stringify({
    hourly: {
      time,
      shortwave_radiation: ghi,
      global_tilted_irradiance: ghi.map((g) => (g > 0 ? 500 : 0)),
      cloud_cover: time.map(() => 20),
      temperature_2m: time.map(() => 22)
    }
  });
}

describe("PVOutput telemetry (e2e)", () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let owner: string;
  let siteId: string;
  let statusBody = history(() => false);
  let weatherUrl = "";
  const realFetch = global.fetch;

  beforeAll(async () => {
    global.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("pvoutput.org/service/r2/getsystem.jsp")) return new Response("E2E roof,5000", { status: 200 });
      if (url.includes("pvoutput.org/service/r2/getstatus.jsp")) {
        return url.includes(`d=${compact}`)
          ? new Response(statusBody, { status: 200 })
          : new Response("Bad request 400: No status found", { status: 400 });
      }
      if (url.includes("open-meteo.com")) {
        weatherUrl = url;
        return new Response(weatherBody(), { status: 200 });
      }
      return realFetch(input, init);
    }) as typeof fetch;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());
    const reg = await http
      .post("/api/v1/auth/register")
      .send({ email: `owner.${run}@e2e.test`, password: PASSWORD, fullName: "E2E owner" })
      .expect(201);
    owner = reg.body.data.accessToken;
    const site = await http
      .post("/api/v1/sites")
      .set("authorization", `Bearer ${owner}`)
      .send({ siteName: "PVOutput roof", address: "1 Test St", latitude: 32.08, longitude: 34.78, timezone: TZ })
      .expect(201);
    siteId = site.body.data.id;
  });

  afterAll(async () => {
    global.fetch = realFetch;
    if (!app) return;
    await app.get(PrismaService).user.deleteMany({ where: { email: { endsWith: `.${run}@e2e.test` } } });
    await app.close();
  });

  const dayTotalWh = async () =>
    (
      await app.get(PrismaService).telemetryReading.aggregate({
        where: { siteId, timestamp: { gte: day.start, lt: day.end } },
        _sum: { productionWh: true }
      })
    )._sum.productionWh;

  it("connects with the owner's key, backfills and never double-counts a re-cut day", async () => {
    // First import: some records were not uploaded yet.
    statusBody = history((i) => i % 3 === 1);
    const created = await http
      .post("/api/v1/telemetry/connections")
      .set("authorization", `Bearer ${owner}`)
      .send({ siteId, vendor: "pvoutput", apiKey: "e2e-key", externalSystemId: "4242" })
      .expect(201);
    expect(JSON.stringify(created.body)).not.toContain("e2e-key");
    expect(await dayTotalWh()).toBe(12_000);

    // Late upload fills the gaps: intervals are cut differently, the total stays the cumulative value.
    statusBody = history(() => false);
    await http.post(`/api/v1/telemetry/connections/${siteId}/sync`).set("authorization", `Bearer ${owner}`).expect(201);
    expect(await dayTotalWh()).toBe(12_000);

    // An answer cut short never shrinks a stored day.
    statusBody = history((i) => i > 24);
    await http.post(`/api/v1/telemetry/connections/${siteId}/sync`).set("authorization", `Bearer ${owner}`).expect(201);
    expect(await dayTotalWh()).toBe(12_000);
  });

  const system = { systemSizeKw: 5, lossPercent: 14, tilt: 20, azimuth: 180 };

  it("builds yesterday as a measured day with its weather and weather-adjusted baseline", async () => {
    const period = await app.get(LossPeriodService).forSite(siteId, system);
    // Cell 22 + 0.03 x 500 = 37 °C -> 0.5 x (1 - 0.004 x 12) = 0.476 kWh/m² per hour, 10 hours.
    expect(period).toEqual({
      date: day.date,
      actualKwh: 12,
      weather: { cloudCoverPercent: 20, maxTemperatureC: 22, daylightHours: 10, effectiveIrradiationKwhM2: expect.closeTo(4.76, 9) },
      weatherAdjustedKwh: expect.closeTo(5 * 4.76 * 0.97 * 0.86, 9)
    });
    // South in our convention is 0 in Open-Meteo's.
    expect(new URL(weatherUrl).searchParams.get("azimuth")).toBe("0");
    expect(new URL(weatherUrl).searchParams.get("hourly")).toContain("global_tilted_irradiance");
  });

  it("has no measured day without a valid panel orientation", async () => {
    const service = app.get(LossPeriodService);
    expect(await service.forSite(siteId, { systemSizeKw: 5, lossPercent: 14 })).toBeNull();
    expect(await service.forSite(siteId, { ...system, tilt: 95 })).toBeNull();
    expect(await service.forSite(siteId, { ...system, azimuth: Number.NaN })).toBeNull();
  });

  it("does not treat a mock connection as measured", async () => {
    await app.get(PrismaService).inverterConnection.update({ where: { siteId }, data: { vendor: "mock" } });
    expect(await app.get(LossPeriodService).forSite(siteId, system)).toBeNull();
  });
});
