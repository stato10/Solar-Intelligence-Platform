import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { EMAIL_SENDER } from "../src/integrations/email/email-sender.interface";
import { SmtpEmailService } from "../src/integrations/email/smtp-email.service";
import { AlertDeliveryScheduler } from "../src/notifications/alert-delivery.scheduler";
import { AlertDeliveryService } from "../src/notifications/alert-delivery.service";
import { MAX_CODES_PER_DAY, MAX_CODE_ATTEMPTS, NotificationSettingsService } from "../src/notifications/notification-settings.service";
import { SitePerformanceScheduler } from "../src/performance/site-performance.scheduler";
import { PrismaService } from "../src/prisma/prisma.service";
import { FakeSmtp } from "./fake-smtp";

/** Alerts outside the app (ADR-0015): real database, real SMTP sender, fake mail server. */
const run = `notify${Date.now().toString(36)}`;
const MINUTE = 60_000;
/** 10:00 in Jerusalem (UTC+2). */
const MORNING = new Date("2026-12-22T08:00:00Z");

describe("Notifications (e2e)", () => {
  const smtp = new FakeSmtp();
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;
  let settings: NotificationSettingsService;
  let deliveries: AlertDeliveryService;
  const address = (name: string) => `${name}.${run}@e2e.test`;
  const mailsTo = (name: string) => smtp.mails.filter((m) => m.to.includes(address(name)));
  const lastCode = (name: string) => /Subject: (\d{6}) is your/.exec(mailsTo(name).at(-1)?.body ?? "")?.[1] ?? "none";
  const wrong = (code: string) => (code === "000000" ? "000001" : "000000");

  async function register(name: string): Promise<{ id: string; token: string }> {
    const res = await http
      .post("/api/v1/auth/register")
      .send({ email: address(name), password: "Sup3rSecret!pw", fullName: `E2E ${name}` })
      .expect(201);
    return { id: res.body.data.user.id, token: res.body.data.accessToken };
  }

  const call = (method: "get" | "post" | "patch", path: string, token: string) =>
    http[method](`/api/v1/notifications/${path}`).set("authorization", `Bearer ${token}`);

  async function confirmedOwner(name: string) {
    const owner = await register(name);
    await settings.sendCode(owner.id);
    await settings.confirm(owner.id, lastCode(name));
    return owner;
  }

  /** A connected site with one open alert. */
  async function siteWithAlert(userId: string, siteName = "Roof", timezone = "Asia/Jerusalem") {
    const site = await prisma.site.create({
      data: {
        userId, siteName, address: "1 Test St", latitude: 32, longitude: 34.9, timezone,
        inverterConnection: { create: { vendor: "solaredge", apiKeyEncrypted: "x", status: "active" } },
        tariffs: { create: { selfConsumptionRate: 0.5, exportRate: 0.5, currency: "ILS", effectiveFrom: MORNING } }
      }
    });
    const day = new Date("2026-12-21T00:00:00Z");
    const alert = await prisma.productionAlert.create({
      data: {
        siteId: site.id, openKey: site.id, kind: "single_day_drop", since: day, lastDate: day, expectedKwh: 48.2, actualKwh: 39.4,
        evidenceDays: 1, affectedDaysPerMonth: 30, referenceLevel: 1, modelKey: "m"
      }
    });
    return { siteId: site.id, alertId: alert.id };
  }

  beforeAll(async () => {
    const port = await smtp.start();
    const email = { host: "127.0.0.1", port, user: "", password: "", from: "Solar Intelligence <alerts@e2e.test>" };
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EMAIL_SENDER)
      .useValue(new SmtpEmailService(new ConfigService({ app: { email } })))
      // The tests choose the time; a real tick would send in between.
      .overrideProvider(AlertDeliveryScheduler).useValue({})
      .overrideProvider(SitePerformanceScheduler).useValue({})
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
    settings = app.get(NotificationSettingsService);
    deliveries = app.get(AlertDeliveryService);
  });

  afterEach(() => {
    smtp.refuse = false;
  });

  afterAll(async () => {
    if (app) {
      await prisma.user.deleteMany({ where: { email: { endsWith: `.${run}@e2e.test` } } });
      await app.close();
    }
    await smtp.stop();
  });

  it("needs a session, is off by default and cannot be turned on without a confirmed address", async () => {
    for (const [method, path] of [["get", "settings"], ["patch", "settings"], ["post", "email/code"], ["post", "email/confirm"]] as const) {
      await http[method](`/api/v1/notifications/${path}`).expect(401);
    }
    const { token } = await register("fresh");
    const res = await call("get", "settings", token).expect(200);
    expect(res.body.data).toEqual({ email: address("fresh"), emailVerified: false, productionAlertEmail: false, emailAvailable: true });
    await call("patch", "settings", token).send({ productionAlertEmail: true }).expect(409);
    await call("patch", "settings", token).send({ productionAlertEmail: false, email: "x@y.com" }).expect(400);
  });

  it("confirms the address with an emailed code, then turns on and off", async () => {
    const { token } = await register("code");
    await call("post", "email/confirm", token).send({ code: "123456" }).expect(400);
    await call("post", "email/code", token).expect(200);
    const code = lastCode("code");
    await call("post", "email/code", token).expect(429); // pause between codes
    await call("post", "email/confirm", token).send({ code: "12ab" }).expect(400);
    await call("post", "email/confirm", token).send({ code: wrong(code) }).expect(400);
    const on = await call("post", "email/confirm", token).send({ code }).expect(200);
    expect(on.body.data).toMatchObject({ emailVerified: true, productionAlertEmail: true });
    const off = await call("patch", "settings", token).send({ productionAlertEmail: false }).expect(200);
    expect(off.body.data).toMatchObject({ emailVerified: true, productionAlertEmail: false });
    await call("patch", "settings", token).send({ productionAlertEmail: true }).expect(200);
  });

  it("stops guessing, expires codes and limits how many are sent", async () => {
    const { id } = await register("limits");
    const at = (minutes: number) => new Date(MORNING.getTime() + minutes * MINUTE);
    await settings.sendCode(id, at(0));
    const first = lastCode("limits");
    // Parallel guesses count too.
    await Promise.allSettled(Array.from({ length: MAX_CODE_ATTEMPTS }, () => settings.confirm(id, wrong(first), at(1))));
    await expect(settings.confirm(id, first, at(1))).rejects.toThrow("wrong or expired");

    await settings.sendCode(id, at(2));
    await expect(settings.confirm(id, lastCode("limits"), at(18))).rejects.toThrow("wrong or expired");

    for (let n = 3; n <= MAX_CODES_PER_DAY; n += 1) await settings.sendCode(id, at(20 + n * 2));
    await expect(settings.sendCode(id, at(60))).rejects.toThrow("Too many codes");
    await settings.sendCode(id, at(25 * 60));
    expect(mailsTo("limits")).toHaveLength(MAX_CODES_PER_DAY + 1);
  });

  it("answers 502 without details when the mail server refuses, and lets the owner retry", async () => {
    const { token } = await register("refused");
    smtp.refuse = true;
    const res = await call("post", "email/code", token).expect(502);
    expect(JSON.stringify(res.body)).not.toContain("quota");
    smtp.refuse = false;
    await call("post", "email/code", token).expect(200);
  });

  it("emails an open alert once, to its owner only, in the daytime", async () => {
    const owner = await confirmedOwner("owner");
    const bystander = await register("bystander");
    await siteWithAlert(owner.id, "Home <b>roof</b>\r\nBcc: evil@e2e.test");
    await siteWithAlert(bystander.id);
    const codes = mailsTo("owner").length;

    await deliveries.deliverOpenAlerts(new Date("2026-12-21T22:10:00Z")); // 00:10 at the site
    expect(mailsTo("owner")).toHaveLength(codes);

    // Two replicas at the same moment.
    await Promise.all([deliveries.deliverOpenAlerts(MORNING), deliveries.deliverOpenAlerts(MORNING)]);
    await deliveries.deliverOpenAlerts(new Date(MORNING.getTime() + 24 * 60 * MINUTE));
    const mails = mailsTo("owner").slice(codes);
    expect(mails).toHaveLength(1);
    expect(mails[0].body).toContain("Subject: Unusual drop in production: Home");
    expect(mails[0].body).toContain("Produced: 39.4 kWh");
    expect(mails[0].body).toContain("Possible loss per month: ₪132.00");
    expect(mails[0].body).not.toContain("<b>roof");
    expect(mails[0].body).not.toMatch(/^Bcc:/m);
    expect(mailsTo("bystander")).toHaveLength(0);
    expect(smtp.mails.some((m) => m.to.includes("evil@e2e.test"))).toBe(false);
  });

  it("tries again later when sending fails", async () => {
    const owner = await confirmedOwner("retry");
    const { alertId } = await siteWithAlert(owner.id);
    const before = mailsTo("retry").length;
    const later = (minutes: number) => new Date(MORNING.getTime() + minutes * MINUTE);
    smtp.refuse = true;
    await deliveries.deliverOpenAlerts(later(0));
    smtp.refuse = false;
    await deliveries.deliverOpenAlerts(later(5)); // still pausing
    expect(mailsTo("retry")).toHaveLength(before);
    await deliveries.deliverOpenAlerts(later(16));
    expect(mailsTo("retry")).toHaveLength(before + 1);
    expect(await prisma.alertDelivery.findFirstOrThrow({ where: { alertId } })).toMatchObject({ attempts: 2, sentAt: expect.any(Date) });
  });

  it("sends nothing for a resolved alert, a disconnected inverter, a changed address or a switched-off setting", async () => {
    const resolved = await confirmedOwner("resolved");
    const { alertId } = await siteWithAlert(resolved.id);
    await prisma.productionAlert.update({ where: { id: alertId }, data: { openKey: null, resolvedAt: MORNING } });

    const disconnected = await confirmedOwner("disconnected");
    const { siteId } = await siteWithAlert(disconnected.id);
    await prisma.inverterConnection.delete({ where: { siteId } });

    const moved = await confirmedOwner("moved");
    await siteWithAlert(moved.id);
    await prisma.user.update({ where: { id: moved.id }, data: { email: address("elsewhere") } });

    const off = await confirmedOwner("off");
    await siteWithAlert(off.id);
    await settings.update(off.id, false);

    const before = smtp.mails.length;
    await deliveries.deliverOpenAlerts(MORNING);
    expect(smtp.mails).toHaveLength(before);
    expect(await settings.get(moved.id)).toMatchObject({ emailVerified: false, productionAlertEmail: false });
  });
});
