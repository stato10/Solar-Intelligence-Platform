import { Inject, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { describeError } from "../common/describe-error";
import { EMAIL_SENDER, type EmailSender } from "../integrations/email/email-sender.interface";
import { SitePerformanceService } from "../performance/site-performance.service";
import { PrismaService } from "../prisma/prisma.service";
import { canSendAt, MAX_DELIVERY_ATTEMPTS, retryAt } from "./delivery-policy";
import { productionAlertEmail } from "./production-alert.email";

/** Emails each open production alert once to the site's owner, if they asked for it (ADR-0015). */
@Injectable()
export class AlertDeliveryService {
  private readonly logger = new Logger(AlertDeliveryService.name);
  private readonly webAppUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly performance: SitePerformanceService,
    @Inject(EMAIL_SENDER) private readonly email: EmailSender,
    config: ConfigService
  ) {
    this.webAppUrl = config.getOrThrow<string>("app.webAppUrl");
  }

  /** Returns how many emails went out. */
  async deliverOpenAlerts(now: Date = new Date()): Promise<number> {
    if (!this.email.isConfigured()) return 0;
    const alerts = await this.prisma.productionAlert.findMany({
      where: {
        openKey: { not: null },
        site: { user: { notificationSettings: { productionAlertEmail: true } } },
        deliveries: {
          none: {
            channel: "email",
            OR: [{ sentAt: { not: null } }, { attempts: { gte: MAX_DELIVERY_ATTEMPTS } }, { nextAttemptAt: { gt: now } }]
          }
        }
      },
      select: {
        id: true,
        siteId: true,
        site: {
          select: {
            siteName: true,
            timezone: true,
            user: { select: { email: true, notificationSettings: { select: { verifiedEmail: true } } } }
          }
        },
        deliveries: { where: { channel: "email" }, select: { attempts: true } }
      },
      orderBy: { createdAt: "asc" }
    });

    let sent = 0;
    for (const { id, siteId, site, deliveries } of alerts) {
      if (site.user.notificationSettings?.verifiedEmail !== site.user.email) continue;
      try {
        if (!canSendAt(now, site.timezone)) continue;
        // Null when the inverter was disconnected; a different id when the alert was replaced meanwhile.
        const { alert } = await this.performance.getSummary(siteId);
        if (alert?.id !== id) continue;
        if (!(await this.claim(id, deliveries[0]?.attempts ?? 0, now))) continue;
        await this.email.send(
          productionAlertEmail({ to: site.user.email, siteName: site.siteName, alert, webAppUrl: this.webAppUrl })
        );
        await this.prisma.alertDelivery.update({
          where: { alertId_channel: { alertId: id, channel: "email" } },
          data: { sentAt: new Date() }
        });
        sent += 1;
      } catch (error) {
        this.logger.warn(`Alert email failed for site ${siteId}: ${describeError(error)}`);
      }
    }
    return sent;
  }

  /**
   * Take the next attempt before sending. Only one process gets it, and a
   * crash or failure leaves the alert to be tried again after a pause.
   */
  private async claim(alertId: string, attempts: number, now: Date): Promise<boolean> {
    const next = { attempts: attempts + 1, nextAttemptAt: retryAt(now, attempts + 1) };
    const { count } =
      attempts === 0
        ? await this.prisma.alertDelivery.createMany({ data: { alertId, channel: "email", ...next }, skipDuplicates: true })
        : await this.prisma.alertDelivery.updateMany({ where: { alertId, channel: "email", attempts, sentAt: null }, data: next });
    return count === 1;
  }
}
