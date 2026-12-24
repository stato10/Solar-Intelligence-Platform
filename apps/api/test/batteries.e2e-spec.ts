import { Test } from "@nestjs/testing";
import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/prisma/prisma.service";

/** Battery assets (ADR-0009): validation, provenance and tenant isolation. */
const run = `bat${Date.now().toString(36)}`;
const PASSWORD = "Sup3rSecret!pw";

describe("Batteries (e2e)", () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let owner: string;
  let other: string;
  let siteId: string;

  async function register(name: string): Promise<string> {
    const res = await http
      .post("/api/v1/auth/register")
      .send({ email: `${name}.${run}@e2e.test`, password: PASSWORD, fullName: `E2E ${name}` })
      .expect(201);
    return res.body.data.accessToken;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());
    owner = await register("owner");
    other = await register("other");
    const site = await http
      .post("/api/v1/sites")
      .set("authorization", `Bearer ${owner}`)
      .send({ siteName: "Battery roof", address: "1 Test St", latitude: 32.8, longitude: 35, timezone: "Asia/Jerusalem" })
      .expect(201);
    siteId = site.body.data.id;
  });

  afterAll(async () => {
    if (!app) return;
    await app.get(PrismaService).user.deleteMany({ where: { email: { endsWith: `.${run}@e2e.test` } } });
    await app.close();
  });

  it("creates a battery with passport fields and provenance, and updates it", async () => {
    const created = await http
      .post("/api/v1/batteries")
      .set("authorization", `Bearer ${owner}`)
      .send({
        siteId,
        nominalCapacityKwh: 5.12,
        usableCapacityKwh: 5,
        chemistry: "lfp",
        serialNumber: "SN-TEST-1",
        stateOfHealthPercent: 99,
        passportUrl: "https://passport.example.com/b/1",
        provenance: { stateOfHealthPercent: { source: "battery_passport", reliability: "verified" } }
      })
      .expect(201);
    const battery = created.body.data;
    expect(battery.provenance.stateOfHealthPercent).toEqual({ source: "battery_passport", reliability: "verified" });
    expect(battery.provenance.chemistry.source).toBe("user_input");
    expect(battery.dataAccessLevel).toBe("private");

    const updated = await http
      .patch(`/api/v1/batteries/${battery.id}`)
      .set("authorization", `Bearer ${owner}`)
      .send({ cycleCount: 120 })
      .expect(200);
    expect(updated.body.data.cycleCount).toBe(120);
    expect(updated.body.data.createdAt).toBe(battery.createdAt);
    expect(new Date(updated.body.data.updatedAt).getTime()).toBeGreaterThan(new Date(battery.updatedAt).getTime());
    expect(updated.body.data.stateOfHealthPercent).toBe(99);

    const list = await http
      .get(`/api/v1/batteries?siteId=${siteId}`)
      .set("authorization", `Bearer ${owner}`)
      .expect(200);
    expect(list.body.data.map((b: { id: string }) => b.id)).toEqual([battery.id]);
  });

  it("rejects invalid values and server-only provenance", async () => {
    const base = { siteId, nominalCapacityKwh: 10 };
    for (const body of [
      { ...base, usableCapacityKwh: 12 },
      { ...base, passportUrl: "http://insecure.example.com" },
      { ...base, stateOfHealthPercent: 120 },
      { ...base, cycleCount: 5, provenance: { cycleCount: { source: "bms_telemetry", reliability: "measured" } } },
      { ...base, unexpected: true }
    ]) {
      await http.post("/api/v1/batteries").set("authorization", `Bearer ${owner}`).send(body).expect(400);
    }
  });

  it("hides another user's batteries and site", async () => {
    const created = await http
      .post("/api/v1/batteries")
      .set("authorization", `Bearer ${owner}`)
      .send({ siteId, nominalCapacityKwh: 10 })
      .expect(201);
    const id = created.body.data.id;
    await http.get(`/api/v1/batteries/${id}`).set("authorization", `Bearer ${other}`).expect(404);
    await http.patch(`/api/v1/batteries/${id}`).set("authorization", `Bearer ${other}`).send({ cycleCount: 1 }).expect(404);
    await http.delete(`/api/v1/batteries/${id}`).set("authorization", `Bearer ${other}`).expect(404);
    await http
      .post("/api/v1/batteries")
      .set("authorization", `Bearer ${other}`)
      .send({ siteId, nominalCapacityKwh: 10 })
      .expect(404);
    const list = await http.get("/api/v1/batteries").set("authorization", `Bearer ${other}`).expect(200);
    expect(list.body.data).toEqual([]);
    await http.get(`/api/v1/batteries?siteId=${siteId}`).set("authorization", `Bearer ${other}`).expect(404);

    const profile = await http
      .post("/api/v1/devices")
      .set("authorization", `Bearer ${owner}`)
      .send({ siteId, hasBoiler: false, hasEv: false, hasDishwasher: false, hasWashingMachine: false, hasAc: false, hasBattery: true, usageFlexibilityLevel: 3 })
      .expect(201);
    expect(profile.body.data.hasBattery).toBe(true);
    await http.delete(`/api/v1/batteries/${id}`).set("authorization", `Bearer ${owner}`).expect(200);
    const ticked = async () =>
      (await http.get(`/api/v1/devices/${profile.body.data.id}`).set("authorization", `Bearer ${owner}`).expect(200)).body.data.hasBattery;
    expect(await ticked()).toBe(true); // another battery is left
    const left = await http.get(`/api/v1/batteries?siteId=${siteId}`).set("authorization", `Bearer ${owner}`).expect(200);
    for (const battery of left.body.data) {
      await http.delete(`/api/v1/batteries/${battery.id}`).set("authorization", `Bearer ${owner}`).expect(200);
    }
    expect(await ticked()).toBe(false);
    await http.get(`/api/v1/batteries/${id}`).set("authorization", `Bearer ${owner}`).expect(404);
  });

  it("clears the stored country when the site moves", async () => {
    const prisma = app.get(PrismaService);
    await prisma.site.update({ where: { id: siteId }, data: { countryCode: "IL" } });
    await http.patch(`/api/v1/sites/${siteId}`).set("authorization", `Bearer ${owner}`).send({ siteName: "Renamed" }).expect(200);
    expect((await prisma.site.findUnique({ where: { id: siteId } }))?.countryCode).toBe("IL");
    await http.patch(`/api/v1/sites/${siteId}`).set("authorization", `Bearer ${owner}`).send({ latitude: 14.6, longitude: 121 }).expect(200);
    expect((await prisma.site.findUnique({ where: { id: siteId } }))?.countryCode).toBeNull();
  });

  it("requires a token", async () => {
    await http.get("/api/v1/batteries").expect(401);
  });
});
