import { Test } from "@nestjs/testing";
import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { signAccessToken } from "../src/auth/jwt-token";
import { AlertDeliveryService } from "../src/notifications/alert-delivery.service";
import { EMAIL_SENDER, EmailSendError, type EmailMessage } from "../src/notifications/email/email-sender.interface";
import { PrismaService } from "../src/prisma/prisma.service";

/** Alerts by email (ADR-0015) on a real database; only the mail server is replaced. */
const run = `notify${Date.now().toString(36)}`;
const DAY = new Date("2026-12-21T00:00:00Z");
/** 10:00 and 23:00 in Israel. */
const MORNING = new Date("2026-12-22T08:00:00Z");
const NIGHT = new Date("2026-12-22T21:00:00Z");
const MINUTE = 60_000;
/** Later than every run below, so readings count as current. */
const SYNCED = new Date("2026-12-23T06:00:00Z");
const later = (minutes: number) => new Date(MORNING.getTime() + minutes * MINUTE);

describe("Notifications (e2e)", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let deliveries: AlertDeliveryService;
  const sent: EmailMessage[] = [];
  const mail = { enabled: true, failWith: null as Error | null, beforeSend: null as (() => Promise<void>) | null };

  interface Owner { token: string; email: string; userId: string; siteId: string }

  const api = (method: "get" | "post" | "patch", path: string, token?: string) => {
    const req = request(app.getHttpServer())[method](`/api/v1${path}`);
    return token ? req.set("authorization", `Bearer ${token}`) : req;
  };
  const inbox = (owner: Owner) => sent.filter((m) => m.to === owner.email);
  const lastCode = (owner: Owner) => /\b(\d{6})\b/.exec(inbox(owner).at(-1)!.text)![1];

  const deliver = (now: Date) => deliveries.deliverDue(() => now);

  let count = 0;
  async function createOwner(): Promise<Owner> {
    const email = `o${(count += 1)}.${run}@e2e.test`;
    // Not through /auth/register: that route allows ten accounts a minute.
    const user = await prisma.user.create({ data: { email, fullName: "E2E" } });
    const token = signAccessToken({ sub: user.id, email, role: user.role, ver: user.tokenVersion }, process.env.JWT_SECRET!);
    const site = await prisma.site.create({
      data: { userId: user.id, siteName: "Roof", address: "1 Test St", latitude: 32, longitude: 34.8, timezone: "Asia/Jerusalem" }
    });
    await prisma.inverterConnection.create({
      data: { siteId: site.id, vendor: "solaredge", externalSystemId: "1", apiKeyEncrypted: "x", status: "active", lastSyncAt: SYNCED }
    });
    return { token, email, userId: user.id, siteId: site.id };
  }

  async function confirm(owner: Owner) {
    await api("post", "/notifications/email/code", owner.token).send({}).expect(200);
    const code = lastCode(owner);
    await api("post", "/notifications/email/confirm", owner.token).send({ code }).expect(200);
    sent.length = 0;
  }

  const openAlert = (owner: Owner) =>
    prisma.productionAlert.create({
      data: {
        siteId: owner.siteId, openKey: owner.siteId, kind: "single_day_drop", since: DAY, lastDate: DAY,
        expectedKwh: 48.2, actualKwh: 39.4, evidenceDays: 1, affectedDaysPerMonth: 30, referenceLevel: 1, modelKey: "m"
      }
    });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EMAIL_SENDER)
      .useValue({
        get enabled() { return mail.enabled; },
        send: async (message: EmailMessage) => {
          await mail.beforeSend?.();
          if (mail.failWith) throw mail.failWith;
          sent.push(message);
        }
      })
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    deliveries = app.get(AlertDeliveryService);
  });

  beforeEach(() => {
    sent.length = 0;
    mail.enabled = true;
    mail.failWith = null;
    mail.beforeSend = null;
  });

  afterEach(async () => {
    await prisma.productionAlert.deleteMany({ where: { site: { user: { email: { endsWith: `.${run}@e2e.test` } } } } });
  });

  afterAll(async () => {
    if (!app) return;
    await prisma.user.deleteMany({ where: { email: { endsWith: `.${run}@e2e.test` } } });
    await app.close();
  });

  describe("settings", () => {
    it("need a login and start with email off", async () => {
      await api("get", "/notifications/settings").expect(401);
      await api("patch", "/notifications/settings").send({}).expect(401);
      await api("post", "/notifications/email/code").expect(401);
      await api("post", "/notifications/email/confirm").send({ code: "123456" }).expect(401);
      const owner = await createOwner();
      const { body } = await api("get", "/notifications/settings", owner.token).expect(200);
      expect(body.data).toEqual({
        email: owner.email, emailAvailable: true, emailVerified: false, codePending: false, emailAlerts: false,
        quietHoursEnabled: true, quietStart: "21:00", quietEnd: "07:00"
      });
    });

    it("turn email on only through a confirmed address", async () => {
      const owner = await createOwner();
      await api("patch", "/notifications/settings", owner.token).send({ emailAlerts: true }).expect(409);
      await api("post", "/notifications/email/code", owner.token).send({}).expect(200);
      await api("post", "/notifications/email/code", owner.token).send({}).expect(429); // one a minute
      const code = lastCode(owner);
      expect((await api("get", "/notifications/settings", owner.token)).body.data.codePending).toBe(true);
      const stored = await prisma.notificationSettings.findUniqueOrThrow({ where: { userId: owner.userId } });
      expect(JSON.stringify(stored)).not.toContain(code);

      // Another account cannot use the code.
      const other = await createOwner();
      await api("post", "/notifications/email/confirm", other.token).send({ code }).expect(400);

      const { body } = await api("post", "/notifications/email/confirm", owner.token).send({ code }).expect(200);
      expect(body.data).toMatchObject({ emailVerified: true, emailAlerts: true });
      await api("post", "/notifications/email/confirm", owner.token).send({ code }).expect(400); // used up

      // A changed address is a new address.
      await prisma.user.update({ where: { id: owner.userId }, data: { email: `new.${owner.email}` } });
      const changed = await api("get", "/notifications/settings", owner.token).expect(200);
      expect(changed.body.data).toMatchObject({ emailVerified: false, emailAlerts: false });
    });

    it("stop guessing after five wrong codes, and codes expire", async () => {
      const owner = await createOwner();
      await api("post", "/notifications/email/code", owner.token).send({}).expect(200);
      const code = lastCode(owner);
      const wrong = code === "000000" ? "111111" : "000000";
      for (let i = 0; i < 5; i += 1) {
        await api("post", "/notifications/email/confirm", owner.token).send({ code: wrong }).expect(400);
      }
      await api("post", "/notifications/email/confirm", owner.token).send({ code }).expect(400);

      const slow = await createOwner();
      await api("post", "/notifications/email/code", slow.token).send({}).expect(200);
      await prisma.notificationSettings.update({ where: { userId: slow.userId }, data: { codeExpiresAt: new Date(0) } });
      await api("post", "/notifications/email/confirm", slow.token).send({ code: lastCode(slow) }).expect(400);
    });

    it("limit codes to five a day, and do not count one that was not sent", async () => {
      const owner = await createOwner();
      mail.failWith = new EmailSendError("SMTP EAUTH 535", "server");
      await api("post", "/notifications/email/code", owner.token).send({}).expect(502);
      mail.failWith = null;
      const allowRetry = () =>
        prisma.notificationSettings.update({ where: { userId: owner.userId }, data: { codeSentAt: new Date(0) } });
      for (let i = 0; i < 5; i += 1) {
        await api("post", "/notifications/email/code", owner.token).send({}).expect(200);
        await allowRetry();
      }
      await api("post", "/notifications/email/code", owner.token).send({}).expect(429);
      expect(inbox(owner)).toHaveLength(5);
    });

    it("keep a code that may have arrived, or that a newer request sent", async () => {
      const owner = await createOwner();
      const pending = async () => (await api("get", "/notifications/settings", owner.token)).body.data.codePending;
      mail.failWith = new EmailSendError("SMTP ETIMEDOUT", "timeout");
      await api("post", "/notifications/email/code", owner.token).send({}).expect(502);
      expect(await pending()).toBe(true);

      await prisma.notificationSettings.update({ where: { userId: owner.userId }, data: { codeSentAt: new Date(0) } });
      mail.beforeSend = async () => {
        await prisma.notificationSettings.update({ where: { userId: owner.userId }, data: { codeHash: "newer" } });
      };
      mail.failWith = new EmailSendError("SMTP ECONNECTION", "server");
      await api("post", "/notifications/email/code", owner.token).send({}).expect(502);
      expect(await pending()).toBe(true);
    });

    it("validate quiet hours, and say when the server has no email", async () => {
      const owner = await createOwner();
      await api("patch", "/notifications/settings", owner.token).send({ quietStart: "25:00" }).expect(400);
      await api("patch", "/notifications/settings", owner.token).send({ verifiedEmail: owner.email }).expect(400);
      const { body } = await api("patch", "/notifications/settings", owner.token).send({ quietStart: "22:30" }).expect(200);
      expect(body.data).toMatchObject({ quietStart: "22:30", quietEnd: "07:00", emailAlerts: false });
      mail.enabled = false;
      expect((await api("get", "/notifications/settings", owner.token)).body.data.emailAvailable).toBe(false);
      await api("post", "/notifications/email/code", owner.token).send({}).expect(503);
    });
  });

  describe("delivery", () => {
    it("emails an open alert once, and once more when it lasts", async () => {
      const owner = await createOwner();
      await confirm(owner);
      const alert = await openAlert(owner);
      await deliver(MORNING);
      await deliver(later(5));
      expect(inbox(owner)).toHaveLength(1);
      expect(inbox(owner)[0].text).toContain("39.4 kWh");

      await prisma.productionAlert.update({ where: { id: alert.id }, data: { kind: "persistent_underperformance", evidenceDays: 5 } });
      await deliver(later(10));
      expect(inbox(owner)).toHaveLength(2);
      expect(inbox(owner)[1].subject).toMatch(/lasting/);

      await prisma.productionAlert.update({ where: { id: alert.id }, data: { kind: "single_day_drop" } });
      await deliver(later(15));
      expect(inbox(owner)).toHaveLength(2);
    });

    it("sends one email when two replicas run at the same moment", async () => {
      const owner = await createOwner();
      await confirm(owner);
      await openAlert(owner);
      await Promise.all([deliver(MORNING), deliver(MORNING), deliver(MORNING)]);
      expect(inbox(owner)).toHaveLength(1);
    });

    it("waits for quiet hours to end", async () => {
      const owner = await createOwner();
      await confirm(owner);
      await openAlert(owner);
      await deliver(NIGHT);
      expect(inbox(owner)).toHaveLength(0);
      await deliver(new Date("2026-12-23T05:00:00Z")); // 07:00
      expect(inbox(owner)).toHaveLength(1);
    });

    it("sends nothing when off, unconfirmed, closed, disconnected, or to a changed address", async () => {
      const owners = await Promise.all([1, 2, 3, 4, 5].map(createOwner));
      const [off, unconfirmed, closed, disconnected, moved] = owners;
      for (const owner of [off, closed, disconnected, moved]) await confirm(owner);
      for (const owner of owners) await openAlert(owner);
      await api("patch", "/notifications/settings", off.token).send({ emailAlerts: false }).expect(200);
      await prisma.notificationSettings.create({ data: { userId: unconfirmed.userId, emailAlerts: true } });
      await prisma.productionAlert.updateMany({ where: { siteId: closed.siteId }, data: { openKey: null, resolvedAt: MORNING } });
      await prisma.inverterConnection.deleteMany({ where: { siteId: disconnected.siteId } });
      await prisma.user.update({ where: { id: moved.userId }, data: { email: `new.${moved.email}` } });
      await deliver(MORNING);
      expect(sent).toHaveLength(0);
    });

    it("retries later when the mail server fails, and gives up on a refused address", async () => {
      const owner = await createOwner();
      await confirm(owner);
      const alert = await openAlert(owner);
      mail.failWith = new EmailSendError("SMTP ECONNECTION", "server");
      await deliver(MORNING);
      mail.failWith = null;
      await deliver(later(5));
      expect(inbox(owner)).toHaveLength(0);
      await deliver(later(20));
      expect(inbox(owner)).toHaveLength(1);
      expect(await prisma.alertDelivery.findFirstOrThrow({ where: { alertId: alert.id } })).toMatchObject({ status: "sent", attempts: 2 });

      const refused = await createOwner();
      await confirm(refused);
      const lost = await openAlert(refused);
      mail.failWith = new EmailSendError("SMTP EENVELOPE 550", "recipient_refused");
      await deliver(MORNING);
      expect(await prisma.alertDelivery.findFirstOrThrow({ where: { alertId: lost.id } })).toMatchObject({ status: "failed" });
    });

    it("continues after one full mailbox, but stops when the mail server fails", async () => {
      for (let i = 0; i < 3; i += 1) {
        const owner = await createOwner();
        await confirm(owner);
        await openAlert(owner);
      }
      let tried = 0;
      mail.beforeSend = async () => {
        tried += 1;
        throw new EmailSendError("SMTP EAUTH 535", "server");
      };
      await deliver(MORNING);
      expect(tried).toBe(1);

      tried = 0;
      mail.beforeSend = async () => {
        tried += 1;
        if (tried === 1) throw new EmailSendError("SMTP EENVELOPE 452", "recipient_later");
      };
      await deliver(later(20));
      expect(tried).toBe(3);
      expect(sent).toHaveLength(2);
    });

    it("waits for current readings, so a drop that ended while the server was off is not sent", async () => {
      const owner = await createOwner();
      await confirm(owner);
      await openAlert(owner);
      const syncedAt = (lastSyncAt: Date) =>
        prisma.inverterConnection.update({ where: { siteId: owner.siteId }, data: { lastSyncAt } });
      await syncedAt(new Date(MORNING.getTime() - 60 * MINUTE));
      await deliver(MORNING);
      expect(inbox(owner)).toHaveLength(0);
      await syncedAt(MORNING);
      await deliver(later(5));
      expect(inbox(owner)).toHaveLength(1);
    });
  });
});
