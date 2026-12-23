import { Test } from "@nestjs/testing";
import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { type Prisma, PrismaService } from "../src/prisma/prisma.service";

/**
 * Boots the real API against the Postgres in DATABASE_URL and checks the
 * contracts that matter most: auth, tenant isolation, pagination, leads,
 * and the error shape. Every run uses fresh, unique emails.
 */
const run = Date.now().toString(36);
const PASSWORD = "Sup3rSecret!pw";

describe("API (e2e)", () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;

  async function register(name: string): Promise<{ token: string; userId: string }> {
    const res = await http
      .post("/api/v1/auth/register")
      .send({ email: `${name}.${run}@e2e.test`, password: PASSWORD, fullName: `E2E ${name}` })
      .expect(201);
    return { token: res.body.data.accessToken, userId: res.body.data.user.id };
  }

  async function createSite(token: string, siteName: string): Promise<string> {
    const res = await http
      .post("/api/v1/sites")
      .set("authorization", `Bearer ${token}`)
      .send({
        siteName,
        address: "1 Test Street, Haifa",
        latitude: 32.8,
        longitude: 35,
        timezone: "Asia/Jerusalem"
      })
      .expect(201);
    return res.body.data.id;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());
  });

  afterAll(async () => {
    if (!app) return;
    const prisma = app.get(PrismaService);
    await prisma.user.deleteMany({ where: { email: { endsWith: `.${run}@e2e.test` } } });
    await app.close();
  });

  describe("one solar system and tariff per site (X49)", () => {
    it("waits for a create already in progress, then answers 409", async () => {
      const { token } = await register("parallel");
      const siteId = await createSite(token, "Parallel");
      const prisma = app.get(PrismaService);
      const system = { siteId, systemSizeKw: 8, tilt: 20, azimuth: 180, panelWattage: 400, panelEfficiency: 20 };
      const tariff = { siteId, selfConsumptionRate: 0.6, exportRate: 0, selfUsePercent: 30, currency: "ILS", effectiveFrom: "2026-12-01T00:00:00.000Z" };

      /** Another create holds the site and has inserted its row, but not committed, when the request arrives. */
      const postDuring = async (path: string, body: object, insert: (tx: Prisma.TransactionClient) => Promise<unknown>) => {
        const pending = await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT 1 FROM "Site" WHERE "id" = ${siteId} FOR UPDATE`;
          await insert(tx);
          const response = http.post(`/api/v1/${path}`).set("authorization", `Bearer ${token}`).send(body).then((r) => r.status);
          await new Promise((resolve) => setTimeout(resolve, 300));
          return { response };
        });
        return pending.response;
      };
      expect(await postDuring("solar-systems", system, (tx) => tx.solarSystem.create({ data: system }))).toBe(409);
      expect(await postDuring("tariffs", tariff, (tx) => tx.tariff.create({ data: tariff }))).toBe(409);
      expect(await prisma.solarSystem.count({ where: { siteId } })).toBe(1);
      expect(await prisma.tariff.count({ where: { siteId } })).toBe(1);
    });
  });

  describe("auth", () => {
    it("registers, logs in with a normalized email and reads /me", async () => {
      const { userId } = await register("alice");
      const login = await http
        .post("/api/v1/auth/login")
        .send({ email: `  ALICE.${run}@E2E.TEST `, password: PASSWORD })
        .expect(201);
      const me = await http
        .get("/api/v1/auth/me")
        .set("authorization", `Bearer ${login.body.data.accessToken}`)
        .expect(200);
      expect(me.body.data.user.id).toBe(userId);
    });

    it("rejects a wrong password without saying which part was wrong", async () => {
      const res = await http
        .post("/api/v1/auth/login")
        .send({ email: `alice.${run}@e2e.test`, password: "wrong-password" })
        .expect(401);
      expect(res.body.message).toBe("Invalid credentials");
    });

    it("revokes every token on logout", async () => {
      const { token } = await register("logout");
      await http.post("/api/v1/auth/logout").set("authorization", `Bearer ${token}`).expect(200);
      await http.get("/api/v1/auth/me").set("authorization", `Bearer ${token}`).expect(401);
    });

    it("requires a token on protected routes", async () => {
      await http.get("/api/v1/sites").expect(401);
    });
  });

  describe("sites", () => {
    let owner: { token: string; userId: string };
    let other: { token: string; userId: string };
    let siteIds: string[];

    beforeAll(async () => {
      owner = await register("owner");
      other = await register("other");
      siteIds = [];
      for (let i = 1; i <= 3; i += 1) {
        siteIds.push(await createSite(owner.token, `Owner roof ${i}`));
      }
    });

    it("pages in the database and reports the total", async () => {
      const res = await http
        .get("/api/v1/sites?page=2&limit=2")
        .set("authorization", `Bearer ${owner.token}`)
        .expect(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.meta.pagination).toEqual({ page: 2, limit: 2, total: 3, totalPages: 2 });
      expect(res.body.meta.version).toBe("v1");
    });

    it("only lists the caller's own sites, even when asked for another user's", async () => {
      const res = await http
        .get(`/api/v1/sites?userId=${owner.userId}`)
        .set("authorization", `Bearer ${other.token}`)
        .expect(200);
      expect(res.body.data).toEqual([]);
    });

    it("returns 404 for another user's site", async () => {
      await http
        .get(`/api/v1/sites/${siteIds[0]}`)
        .set("authorization", `Bearer ${other.token}`)
        .expect(404);
    });

    it("stores tariff rates exactly and returns them as numbers", async () => {
      await http
        .post("/api/v1/tariffs")
        .set("authorization", `Bearer ${owner.token}`)
        .send({
          siteId: siteIds[0],
          selfConsumptionRate: 0.6123,
          exportRate: 0.48,
          currency: "ILS",
          effectiveFrom: "2026-01-01T00:00:00.000Z"
        })
        .expect(201);
      const res = await http
        .get(`/api/v1/tariffs?siteId=${siteIds[0]}`)
        .set("authorization", `Bearer ${owner.token}`)
        .expect(200);
      expect(res.body.data[0]).toMatchObject({ selfConsumptionRate: 0.6123, exportRate: 0.48, selfUsePercent: null });

      const patch = (selfUsePercent: unknown) =>
        http
          .patch(`/api/v1/tariffs/${res.body.data[0].id}`)
          .set("authorization", `Bearer ${owner.token}`)
          .send({ selfUsePercent });
      expect((await patch(35).expect(200)).body.data).toMatchObject({ selfUsePercent: 35, exportRate: 0.48 });
      await patch(101).expect(400);
      await patch(-1).expect(400);
      expect((await patch(0).expect(200)).body.data.selfUsePercent).toBe(0);
      expect((await patch(null).expect(200)).body.data.selfUsePercent).toBeNull();

      const otherList = await http.get("/api/v1/tariffs").set("authorization", `Bearer ${other.token}`).expect(200);
      expect(otherList.body.meta.pagination.total).toBe(0);
    });

    it("accepts a solar system without a last cleaning date, and lets it be set and cleared", async () => {
      const auth = { authorization: `Bearer ${owner.token}` };
      const system = {
        siteId: siteIds[1],
        systemSizeKw: 6,
        tilt: 25,
        azimuth: 180,
        panelWattage: 410,
        panelEfficiency: 21
      };
      const created = await http.post("/api/v1/solar-systems").set(auth).send(system).expect(201);
      expect(created.body.data.lastCleaningDate).toBeNull();
      const id = created.body.data.id;

      const set = await http
        .patch(`/api/v1/solar-systems/${id}`)
        .set(auth)
        .send({ lastCleaningDate: "2026-03-01T00:00:00.000Z" })
        .expect(200);
      expect(set.body.data.lastCleaningDate).toBe("2026-03-01T00:00:00.000Z");

      const cleared = await http
        .patch(`/api/v1/solar-systems/${id}`)
        .set(auth)
        .send({ lastCleaningDate: null })
        .expect(200);
      expect(cleared.body.data.lastCleaningDate).toBeNull();
    });

    it("rejects a last cleaning date in the future", async () => {
      const nextMonth = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      const res = await http
        .post("/api/v1/solar-systems")
        .set("authorization", `Bearer ${owner.token}`)
        .send({
          siteId: siteIds[2],
          systemSizeKw: 6,
          tilt: 25,
          azimuth: 180,
          panelWattage: 410,
          panelEfficiency: 21,
          lastCleaningDate: nextMonth
        })
        .expect(400);
      expect(res.body.message).toContain("lastCleaningDate cannot be in the future");
    });

    it("keeps leads private and stores demo leads without a site", async () => {
      await http
        .post("/api/v1/leads/intents")
        .set("authorization", `Bearer ${other.token}`)
        .send({ siteId: siteIds[0], sourceType: "cleaning_recommendation", title: "Not mine" })
        .expect(404);

      const demo = await http
        .post("/api/v1/leads/intents")
        .set("authorization", `Bearer ${owner.token}`)
        .send({ siteId: "site-demo-001", sourceType: "ev_recommendation", title: "Demo", estimatedValue: 12.345 })
        .expect(201);
      expect(demo.body.data).toMatchObject({ siteId: null, estimatedValue: 12.35 });

      const othersDemoLeads = await http
        .get("/api/v1/leads/intents/site-demo-001")
        .set("authorization", `Bearer ${other.token}`)
        .expect(200);
      expect(othersDemoLeads.body.data).toEqual([]);
    });
  });

  describe("errors", () => {
    it("returns validation errors with the request's correlation id", async () => {
      const res = await http
        .post("/api/v1/auth/register")
        .set("x-correlation-id", "e2e-corr-1")
        .send({ email: "not-an-email" })
        .expect(400);
      expect(res.headers["x-correlation-id"]).toBe("e2e-corr-1");
      expect(res.body).toMatchObject({ statusCode: 400, error: "Bad Request", correlationId: "e2e-corr-1" });
      expect(Array.isArray(res.body.message)).toBe(true);
    });

    it("ignores correlation ids that are not plain tokens", async () => {
      const res = await http.get("/api/v1/sites").set("x-correlation-id", "bad id\twith tabs").expect(401);
      expect(res.headers["x-correlation-id"]).not.toContain("bad id");
    });
  });
});
