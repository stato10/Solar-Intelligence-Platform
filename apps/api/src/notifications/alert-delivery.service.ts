import { Inject, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { describeError } from "../common/describe-error";
import { SitePerformanceService } from "../performance/site-performance.service";
import { PrismaService, type Prisma } from "../prisma/prisma.service";
import { EMAIL_SENDER, EmailSendError, type EmailSender } from "./email/email-sender.interface";
import { productionAlertEmail } from "./email/production-alert.email";
import { isQuietTime } from "./quiet-hours";

const MINUTE_MS = 60_000;
/** Wait after the n-th attempt. The first wait is also how long one replica holds the claim, so it is longer than a send. */
const RETRY_AFTER_MS = [20, 60, 240, 720, 1440].map((minutes) => minutes * MINUTE_MS);
const MAX_ATTEMPTS = RETRY_AFTER_MS.length + 1;
/**
 * Readings sync every 15 minutes. An older sync means the server was off or
 * the inverter's service is down, so a drop may be over without us knowing.
 */
const MAX_SYNC_AGE_MS = 45 * MINUTE_MS;
const PAGE_SIZE = 100;

const alertSelect = {
  id: true,
  kind: true,
  siteId: true,
  site: {
    select: {
      siteName: true,
      timezone: true,
      user: { select: { email: true, notificationSettings: true } }
    }
  }
} satisfies Prisma.ProductionAlertSelect;

type DueAlert = Prisma.ProductionAlertGetPayload<{ select: typeof alertSelect }>;

/**
 * Sends each open production alert to its owner's email (ADR-0015): once when
 * it opens, and once more if an early warning turns out to last. `AlertDelivery`
 * records what was sent, so restarts and replicas do not repeat it.
 */
@Injectable()
export class AlertDeliveryService {
  private readonly logger = new Logger(AlertDeliveryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly performance: SitePerformanceService,
    private readonly config: ConfigService,
    @Inject(EMAIL_SENDER) private readonly emailSender: EmailSender
  ) {}

  /** `clock` is read again for every message: a long run must not work with an old time. */
  async deliverDue(clock: () => Date = () => new Date()): Promise<void> {
    if (!this.emailSender.enabled) return;
    let cursor: string | undefined;
    for (;;) {
      const page: DueAlert[] = await this.prisma.productionAlert.findMany({
        where: this.dueWhere(clock()),
        select: alertSelect,
        orderBy: { id: "asc" },
        take: PAGE_SIZE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {})
      });
      for (const alert of page) {
        try {
          await this.deliver(alert, clock());
        } catch (error) {
          this.logger.warn(`Alert ${alert.id} was not emailed: ${describeError(error)}`);
          // The rest would fail too, and use up their attempts.
          if (error instanceof EmailSendError && (error.failure === "server" || error.failure === "timeout")) return;
        }
      }
      if (page.length < PAGE_SIZE) return;
      cursor = page[page.length - 1].id;
    }
  }

  /** Open alerts of owners who want email, without a finished or waiting message for the alert's stage. */
  private dueWhere(now: Date): Prisma.ProductionAlertWhereInput {
    const handled: Prisma.AlertDeliveryWhereInput[] = [{ status: { not: "pending" } }, { nextAttemptAt: { gt: now } }];
    return {
      openKey: { not: null },
      site: {
        user: { notificationSettings: { emailAlerts: true, verifiedEmail: { not: null } } },
        inverterConnection: { lastSyncAt: { gte: new Date(now.getTime() - MAX_SYNC_AGE_MS) } }
      },
      OR: [
        // After a "lasting" message, "early warning" would be a step back.
        { kind: "single_day_drop", deliveries: { none: { channel: "email", OR: [...handled, { stage: "lasting" }] } } },
        { kind: { not: "single_day_drop" }, deliveries: { none: { channel: "email", stage: "lasting", OR: handled } } }
      ]
    };
  }

  private async deliver(alert: DueAlert, now: Date): Promise<void> {
    const { site } = alert;
    const { email, notificationSettings: settings } = site.user;
    if (!settings || settings.verifiedEmail !== email) return; // the address changed since it was confirmed
    if (isQuietTime(now, site.timezone, settings)) return;
    // The same figures the app shows; none when the inverter was disconnected meanwhile.
    const current = (await this.performance.getSummary(alert.siteId)).alert;
    if (current?.id !== alert.id || current.kind !== alert.kind) return;

    const key = {
      alertId: alert.id,
      channel: "email" as const,
      stage: alert.kind === "single_day_drop" ? ("first_day" as const) : ("lasting" as const)
    };
    const attempt = await this.claim(key, now);
    if (attempt === null) return;
    const where = { alertId_channel_stage: key };
    try {
      await this.emailSender.send({
        to: email,
        ...productionAlertEmail(site.siteName, current, this.config.get<string>("app.webAppUrl") ?? "")
      });
    } catch (error) {
      if (attempt >= MAX_ATTEMPTS || (error instanceof EmailSendError && error.failure === "recipient_refused")) {
        await this.prisma.alertDelivery.update({ where, data: { status: "failed" } });
      }
      throw error;
    }
    await this.prisma.alertDelivery.update({ where, data: { status: "sent", sentAt: now } });
  }

  /** Takes the message for this process and returns the attempt number, or null when another one has it. */
  private async claim(key: Prisma.AlertDeliveryAlertIdChannelStageCompoundUniqueInput, now: Date): Promise<number | null> {
    await this.prisma.alertDelivery.createMany({ data: [{ ...key, nextAttemptAt: now }], skipDuplicates: true });
    const { attempts } = await this.prisma.alertDelivery.findUniqueOrThrow({ where: { alertId_channel_stage: key } });
    const wait = RETRY_AFTER_MS[Math.min(attempts, RETRY_AFTER_MS.length - 1)];
    const claimed = await this.prisma.alertDelivery.updateMany({
      // `attempts` also guards the claim: a second process read the same number.
      where: { ...key, status: "pending", attempts, nextAttemptAt: { lte: now } },
      data: { attempts: attempts + 1, nextAttemptAt: new Date(now.getTime() + wait) }
    });
    return claimed.count === 1 ? attempts + 1 : null;
  }
}
