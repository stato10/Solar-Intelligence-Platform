import { Test } from "@nestjs/testing";
import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { SelfUseService } from "../src/self-use/self-use.service";
import { formatSiteTime, localDayOf, shiftLocalDate } from "../src/telemetry/connectors/site-time";
import { PrismaService } from "../src/prisma/prisma.service";
import { TelemetryService } from "../src/telemetry/telemetry.service";

/** SolarEdge corrections and switching inverters (TECH_DEBT X44, X45); the vendor is stubbed at the fetch level. */
const run = `tsync${Date.now().toString(36)}`;
const TZ = "Asia/Jerusalem";
const QUARTER = 15 * 60_000;

describe("Telemetry sync (e2e)", () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let owner: string;
  let siteId: string;
  /** Wh per interval start (ms); the stub reports them all, whatever window is asked. */
  let energy = new Map<number, number | null>();
  let energyUrl = "";
  /** The site's meter: Wh sold per local date, of 40 kWh made a day. Null = no meter. */
  let feedIn: ((date: string) => number) | null = null;
  const exportUrls: URL[] = [];
  const realFetch = global.fetch;

  const now = Date.now();
  const yesterday = localDayOf(new Date(localDayOf(new Date(now), TZ).start.getTime() - 1), TZ);
  const noon = yesterday.start.getTime() + 12 * 60 * 60_000;
  const current = Math.floor(now / QUARTER) * QUARTER;

  beforeAll(async () => {
    global.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("solaredge.com") && url.includes("/details")) {
        return Response.json({ details: { name: "E2E roof", location: { timeZone: TZ } } });
      }
      if (url.includes("solaredge.com") && url.includes("/energyDetails")) {
        const asked = new URL(url);
        exportUrls.push(asked);
        const dates: string[] = [];
        const to = (asked.searchParams.get("endTime") as string).slice(0, 10);
        for (let d = (asked.searchParams.get("startTime") as string).slice(0, 10); d <= to; d = shiftLocalDate(d, 1)) dates.push(d);
        const meter = (type: string, wh: (date: string) => number) => ({ type, values: dates.map((d) => ({ date: `${d} 00:00:00`, value: wh(d) })) });
        const meters = [meter("Production", () => 40_000), ...(feedIn ? [meter("FeedIn", feedIn)] : [])];
        return Response.json({ energyDetails: { timeUnit: "DAY", unit: "Wh", meters } });
      }
      if (url.includes("solaredge.com") && url.includes("/energy?")) {
        energyUrl = url;
        const values = [...energy].sort(([a], [b]) => a - b)
          .map(([ms, value]) => ({ date: formatSiteTime(new Date(ms), TZ), value }));
        return Response.json({ energy: { timeUnit: "QUARTER_OF_AN_HOUR", unit: "Wh", values } });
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
      .send({ email: `owner.${run}@e2e.test`, password: "Sup3rSecret!pw", fullName: "E2E owner" })
      .expect(201);
    owner = `Bearer ${reg.body.data.accessToken}`;
    const site = await http
      .post("/api/v1/sites")
      .set("authorization", owner)
      .send({ siteName: "Sync roof", address: "1 Test St", latitude: 32.08, longitude: 34.78, timezone: TZ })
      .expect(201);
    siteId = site.body.data.id;
  });

  afterAll(async () => {
    global.fetch = realFetch;
    if (!app) return;
    await app.get(PrismaService).user.deleteMany({ where: { email: { endsWith: `.${run}@e2e.test` } } });
    await app.close();
  });

  const connect = (body: object) =>
    http.post("/api/v1/telemetry/connections").set("authorization", owner).send({ siteId, apiKey: "e2e-key", ...body }).expect(201);
  const sync = () => http.post(`/api/v1/telemetry/connections/${siteId}/sync`).set("authorization", owner).expect(201);
  const solarEdgeWh = async () =>
    (await app.get(PrismaService).telemetryReading.findMany({ where: { siteId, source: "solaredge" }, orderBy: { timestamp: "asc" } }))
      .map((r) => [r.timestamp.getTime(), r.productionWh]);

  it("stores a real inverter's readings where a simulated one was connected before", async () => {
    await connect({ vendor: "mock" });
    const prisma = app.get(PrismaService);
    const simulated = await prisma.telemetryReading.count({ where: { siteId, source: "mock" } });
    expect(simulated).toBeGreaterThan(0);

    energy = new Map([[noon, 0], [noon + QUARTER, 400], [current, 50]]);
    await connect({ vendor: "solaredge", externalSystemId: "77" });
    // The new inverter gets its own 7-day backfill, and the interval in progress waits.
    const start = new URL(energyUrl).searchParams.get("startTime") as string;
    expect(Date.parse(`${start.replace(" ", "T")}Z`)).toBeLessThan(now - 6 * 24 * 60 * 60_000);
    expect(await solarEdgeWh()).toEqual([[noon, 0], [noon + QUARTER, 400]]);
    expect(await prisma.telemetryReading.count({ where: { siteId, source: "mock" } })).toBe(simulated);

    // The newest reading was taken when its interval ended, not when it began (X61).
    const summary = await app.get(TelemetryService).getSummary(siteId);
    expect(summary.lastReadingAt).toBe(new Date(noon + 2 * QUARTER).toISOString());

    // A new system whose first sync failed must not look alive through the old one's readings.
    await prisma.inverterConnection.update({ where: { siteId }, data: { lastSyncAt: null } });
    expect((await app.get(TelemetryService).getSummary(siteId)).lastReadingAt).toBeNull();
    await prisma.inverterConnection.update({ where: { siteId }, data: { lastSyncAt: new Date() } });

    // Only the connected inverter is shown.
    const readings = await http.get(`/api/v1/telemetry/sites/${siteId}/readings?hours=168`).set("authorization", owner).expect(200);
    expect(readings.body.data.map((r: { source: string }) => r.source)).toEqual(["solaredge", "solaredge"]);
  });

  it("corrects a stored zero and fills yesterday's late readings on the next sync", async () => {
    energy = new Map([[noon, 500], [noon + QUARTER, null], [noon + 2 * QUARTER, 300]]);
    const result = await sync();
    expect(result.body.data).toEqual({ inserted: 2 });
    // An interval without a value keeps what was stored.
    expect(await solarEdgeWh()).toEqual([[noon, 500], [noon + QUARTER, 400], [noon + 2 * QUARTER, 300]]);
  });

  it("takes the self-use share from the meter once it reports, else estimates it (X50)", async () => {
    const telemetry = app.get(TelemetryService);
    const selfUse = (owner: number | null = null) => app.get(SelfUseService).forSite(siteId, owner);
    const days = () => app.get(PrismaService).siteDayExport.count({ where: { siteId } });
    const inDays = (n: number) => new Date(now + n * 86_400_000);
    await app.get(PrismaService).solarSystem.create({
      data: { siteId, systemSizeKw: 10, tilt: 20, azimuth: 180, panelWattage: 400, panelEfficiency: 20 }
    });
    expect(await selfUse()).toEqual({ selfUsePercent: 23, selfUseSource: "estimated" });
    expect(await selfUse(35)).toEqual({ selfUsePercent: 35, selfUseSource: "owner" });

    // No meter: nothing stored, asked for a year, once a day.
    expect(await telemetry.syncDailyExports(siteId)).toEqual({ stored: 0 });
    await telemetry.syncDailyExports(siteId);
    expect(exportUrls).toHaveLength(1);
    expect(exportUrls[0].searchParams.get("startTime")).toBe(`${shiftLocalDate(localDayOf(new Date(now), TZ).date, -365)} 00:00:00`);

    feedIn = () => 30_000;
    expect(await telemetry.syncDailyExports(siteId, inDays(1))).toEqual({ stored: 365 });
    // 1 - 30 / 40, whatever the owner guessed: the meter has a year.
    expect(await selfUse(35)).toEqual({ selfUsePercent: 25, selfUseSource: "measured" });

    const answer = (await http.get(`/api/v1/self-use/sites/${siteId}`).set("authorization", owner).expect(200)).body.data;
    expect(answer).toEqual({ selfUsePercent: 25, selfUseSource: "measured" });
    await http.get(`/api/v1/self-use/sites/${siteId}`).expect(401);
    const other = await http.post("/api/v1/auth/register").send({ email: `other.${run}@e2e.test`, password: "Sup3rSecret!pw", fullName: "Other" }).expect(201);
    await http.get(`/api/v1/self-use/sites/${siteId}`).set("authorization", `Bearer ${other.body.data.accessToken}`).expect(404);

    // One season is not enough to overrule the owner, but it is better than an estimate.
    const recent = new Date(now - 60 * 86_400_000);
    await app.get(PrismaService).siteDayExport.deleteMany({ where: { siteId, date: { lt: recent } } });
    expect((await selfUse(35)).selfUseSource).toBe("owner");
    expect(await selfUse()).toEqual({ selfUsePercent: 25, selfUseSource: "measured" });
    const kept = await days();

    // Later only the last week is read again, and corrected.
    feedIn = () => 20_000;
    expect(await telemetry.syncDailyExports(siteId, inDays(2))).toEqual({ stored: 9 });
    expect(await days()).toBe(kept + 1);

    // Another inverter's meter says nothing about this home.
    await connect({ vendor: "solaredge", externalSystemId: "78" });
    expect(await days()).toBe(0);
    expect((await selfUse()).selfUseSource).toBe("estimated");
  });

  it("never mixes sources after a disconnect", async () => {
    await http.delete(`/api/v1/telemetry/connections/${siteId}`).set("authorization", owner);
    const readings = await http.get(`/api/v1/telemetry/sites/${siteId}/readings?hours=168`).set("authorization", owner).expect(200);
    expect(new Set(readings.body.data.map((r: { source: string }) => r.source))).toEqual(new Set(["solaredge"]));
  });
});
