import { Test } from "@nestjs/testing";
import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/prisma/prisma.service";

/** Regulatory rules reference data (ADR-0009), seeded by the migration. */
const run = `reg${Date.now().toString(36)}`;

describe("Regulatory rules (e2e)", () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let token: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());
    const res = await http
      .post("/api/v1/auth/register")
      .send({ email: `reader.${run}@e2e.test`, password: "Sup3rSecret!pw", fullName: "E2E reader" })
      .expect(201);
    token = res.body.data.accessToken;
  });

  afterAll(async () => {
    if (!app) return;
    await app.get(PrismaService).user.deleteMany({ where: { email: { endsWith: `.${run}@e2e.test` } } });
    await app.close();
  });

  it("lists Israeli rules with the urban premium still pending and not in force", async () => {
    const res = await http.get("/api/v1/regulatory-rules?jurisdiction=il").set("authorization", `Bearer ${token}`).expect(200);
    const premium = res.body.data.find((r: { code: string }) => r.code === "IL-URBAN-PREMIUM-2026");
    expect(premium).toMatchObject({ status: "pending_decision", inForce: false, inForceReason: "not_enacted", effectiveDate: null });
    expect(res.body.data.every((r: { jurisdiction: string }) => r.jurisdiction === "IL")).toBe(true);
  });

  it("reads one rule by code and filters by status", async () => {
    const one = await http.get("/api/v1/regulatory-rules/eu-battery-passport-2027").set("authorization", `Bearer ${token}`).expect(200);
    expect(one.body.data.applicabilityThreshold).toEqual({ storageKwhAbove: 2, assetTypes: ["storage", "pv_plus_storage"] });
    const pending = await http.get("/api/v1/regulatory-rules?status=pending_decision").set("authorization", `Bearer ${token}`).expect(200);
    expect(pending.body.data.every((r: { status: string }) => r.status === "pending_decision")).toBe(true);
  });

  it("validates filters, 404s unknown codes and requires a token", async () => {
    await http.get("/api/v1/regulatory-rules?status=maybe").set("authorization", `Bearer ${token}`).expect(400);
    await http.get("/api/v1/regulatory-rules?jurisdiction=Israel").set("authorization", `Bearer ${token}`).expect(400);
    await http.get("/api/v1/regulatory-rules/NOPE-1").set("authorization", `Bearer ${token}`).expect(404);
    await http.get("/api/v1/regulatory-rules").expect(401);
  });
});
