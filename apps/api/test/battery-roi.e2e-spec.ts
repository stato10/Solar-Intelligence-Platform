import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Test } from "@nestjs/testing";
import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/prisma/prisma.service";

/**
 * Battery ROI wiring (ADR-0009). A stub engine records what the API sends,
 * so the test proves that battery limits and rule binding come from the
 * server, not from the request. The engine math has its own tests.
 */
const run = `roi${Date.now().toString(36)}`;

describe("Battery ROI (e2e)", () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let engine: Server;
  let sent: Record<string, unknown>[] = [];
  let engineStatus = 200;
  let owner: string;
  let other: string;
  let batteryId: string;

  async function register(name: string): Promise<string> {
    const res = await http
      .post("/api/v1/auth/register")
      .send({ email: `${name}.${run}@e2e.test`, password: "Sup3rSecret!pw", fullName: `E2E ${name}` })
      .expect(201);
    return res.body.data.accessToken;
  }

  beforeAll(async () => {
    engine = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        sent.push(JSON.parse(body));
        res.writeHead(engineStatus, { "content-type": "application/json" });
        res.end(JSON.stringify(engineStatus === 422 ? { detail: [{ msg: "Value error, Stream x: bad" }] } : { version: "battery-roi-v1" }));
      });
    });
    await new Promise<void>((resolve) => engine.listen(0, "127.0.0.1", resolve));
    process.env.ENGINE_BASE_URL = `http://127.0.0.1:${(engine.address() as AddressInfo).port}`;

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
      .send({ siteName: "ROI roof", address: "1 Test St", latitude: 32.8, longitude: 35, timezone: "Asia/Jerusalem" })
      .expect(201);
    const battery = await http
      .post("/api/v1/batteries")
      .set("authorization", `Bearer ${owner}`)
      .send({
        siteId: site.body.data.id, nominalCapacityKwh: 10, usableCapacityKwh: 9.5, maxDischargeKw: 5, stateOfHealthPercent: 96,
        provenance: { stateOfHealthPercent: { source: "battery_passport", reliability: "verified" } }
      })
      .expect(201);
    batteryId = battery.body.data.id;
  });

  afterAll(async () => {
    if (app) {
      await app.get(PrismaService).user.deleteMany({ where: { email: { endsWith: `.${run}@e2e.test` } } });
      await app.close();
    }
    await new Promise((resolve) => engine?.close(resolve));
  });

  beforeEach(() => {
    sent = [];
    engineStatus = 200;
  });

  const streams = [
    { id: "self-use", kind: "self_consumption", basis: "energy", annualEnergyKwh: 2000, valuePerKwh: 0.6 },
    { id: "premium", kind: "premium", basis: "fixed", annualFixed: 150, regulatoryRuleCode: "il-urban-premium-2026" }
  ];

  it("sends stored battery limits and marks the pending urban premium non-binding", async () => {
    const res = await http
      .post(`/api/v1/batteries/${batteryId}/roi`)
      .set("authorization", `Bearer ${owner}`)
      .send({ upfrontCost: 20000, revenueStreams: streams })
      .expect(200);
    expect(sent).toHaveLength(1);
    expect(sent[0].battery).toMatchObject({ usableCapacityKwh: 9.5, maxPowerKw: 5, stateOfHealthPercent: 96, roundTripEfficiencyPercent: 90 });
    expect(sent[0].revenueStreams).toEqual([
      expect.objectContaining({ id: "self-use", binding: true, regulatoryRuleCode: null }),
      expect.objectContaining({ id: "premium", binding: false, regulatoryRuleCode: "IL-URBAN-PREMIUM-2026" })
    ]);
    expect(res.body.data.rules).toEqual([
      expect.objectContaining({ code: "IL-URBAN-PREMIUM-2026", status: "pending_decision", binding: false, reason: "not_enacted" })
    ]);
    expect(res.body.data.inputs.stateOfHealthPercent.provenance).toEqual({ source: "battery_passport", reliability: "verified" });
    expect(res.body.data.inputs.roundTripEfficiencyPercent.provenance.reliability).toBe("assumed");
    expect(res.body.data.result).toEqual({ version: "battery-roi-v1" });
  });

  it("rejects a client-sent binding flag, unknown rules and bad groups before calling the engine", async () => {
    const roi = () => http.post(`/api/v1/batteries/${batteryId}/roi`).set("authorization", `Bearer ${owner}`);
    await roi().send({ revenueStreams: [{ ...streams[1], binding: true }] }).expect(400);
    await roi().send({ revenueStreams: [{ ...streams[1], regulatoryRuleCode: "XX-NOT-A-RULE" }] }).expect(400);
    await roi().send({ revenueStreams: streams, mutualExclusivity: [["self-use", "ghost"]] }).expect(400);
    await roi().send({ revenueStreams: [streams[0], streams[0]] }).expect(400);
    await roi().send({ revenueStreams: streams, battery: { usableCapacityKwh: 1000 } }).expect(400);
    expect(sent).toHaveLength(0);
  });

  it("maps engine validation errors to 400 and engine failures to 503", async () => {
    engineStatus = 422;
    const bad = await http.post(`/api/v1/batteries/${batteryId}/roi`).set("authorization", `Bearer ${owner}`).send({ revenueStreams: streams }).expect(400);
    expect(bad.body.message).toBe("Stream x: bad");
    engineStatus = 500;
    await http.post(`/api/v1/batteries/${batteryId}/roi`).set("authorization", `Bearer ${owner}`).send({ revenueStreams: streams }).expect(503);
  });

  it("refuses a battery with no remaining state of health", async () => {
    await http.patch(`/api/v1/batteries/${batteryId}`).set("authorization", `Bearer ${owner}`).send({ stateOfHealthPercent: 0 }).expect(200);
    await http.post(`/api/v1/batteries/${batteryId}/roi`).set("authorization", `Bearer ${owner}`).send({ revenueStreams: streams }).expect(400);
    await http.patch(`/api/v1/batteries/${batteryId}`).set("authorization", `Bearer ${owner}`).send({ stateOfHealthPercent: 96 }).expect(200);
    expect(sent).toHaveLength(0);
  });

  it("hides another user's battery", async () => {
    await http.post(`/api/v1/batteries/${batteryId}/roi`).set("authorization", `Bearer ${other}`).send({ revenueStreams: streams }).expect(404);
    await http.post(`/api/v1/batteries/${batteryId}/roi`).send({ revenueStreams: streams }).expect(401);
    expect(sent).toHaveLength(0);
  });
});
