import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { describeError } from "../common/describe-error";
import { EMAIL_SENDER, type EmailSender } from "../integrations/email/email-sender.interface";
import { PrismaService } from "../prisma/prisma.service";
import { emailHtml } from "./email-layout";

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const CODE_TTL_MINUTES = 15;
const RESEND_PAUSE_MS = MINUTE_MS;
export const MAX_CODES_PER_DAY = 5;
export const MAX_CODE_ATTEMPTS = 5;

export interface NotificationSettingsView {
  /** The account's address, where alerts go. */
  email: string;
  emailVerified: boolean;
  productionAlertEmail: boolean;
  /** False when this server has no mail account, so nothing can be sent. */
  emailAvailable: boolean;
}

/** The owner's choice to get alerts by email, and proof that the address is theirs (ADR-0015). */
@Injectable()
export class NotificationSettingsService {
  private readonly logger = new Logger(NotificationSettingsService.name);
  private readonly secret: string;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(EMAIL_SENDER) private readonly email: EmailSender,
    config: ConfigService
  ) {
    this.secret = config.getOrThrow<string>("JWT_SECRET");
  }

  async get(userId: string): Promise<NotificationSettingsView> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { email: true, notificationSettings: true }
    });
    const settings = user.notificationSettings;
    const emailVerified = settings?.verifiedEmail === user.email;
    return {
      email: user.email,
      emailVerified,
      productionAlertEmail: emailVerified && settings?.productionAlertEmail === true,
      emailAvailable: this.email.isConfigured()
    };
  }

  async update(userId: string, productionAlertEmail: boolean): Promise<NotificationSettingsView> {
    const current = await this.get(userId);
    if (productionAlertEmail && !current.emailVerified) {
      throw new ConflictException("Confirm your email address first.");
    }
    await this.prisma.notificationSettings.updateMany({ where: { userId }, data: { productionAlertEmail } });
    return this.get(userId);
  }

  /** Email a code to the account's own address. */
  async sendCode(userId: string, now: Date = new Date()): Promise<{ sentTo: string }> {
    if (!this.email.isConfigured()) throw new ServiceUnavailableException("Email is not set up on this server.");
    const { email } = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });
    await this.prisma.notificationSettings.upsert({ where: { userId }, create: { userId }, update: {} });

    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const pending = {
      codeHash: this.hash(userId, email, code),
      codeEmail: email,
      codeExpiresAt: new Date(now.getTime() + CODE_TTL_MINUTES * MINUTE_MS),
      codeAttempts: 0,
      codeSentAt: now
    };
    const rested = { OR: [{ codeSentAt: null }, { codeSentAt: { lte: new Date(now.getTime() - RESEND_PAUSE_MS) } }] };
    const windowOpen = { codeWindowStart: { gt: new Date(now.getTime() - DAY_MS) } };
    // The limits are part of the updates, so parallel requests cannot pass them together.
    let reserved = await this.prisma.notificationSettings.updateMany({
      where: { userId, ...rested, ...windowOpen, codesInWindow: { lt: MAX_CODES_PER_DAY } },
      data: { ...pending, codesInWindow: { increment: 1 } }
    });
    if (reserved.count === 0) {
      reserved = await this.prisma.notificationSettings.updateMany({
        where: { userId, AND: [rested, { OR: [{ codeWindowStart: null }, { NOT: windowOpen }] }] },
        data: { ...pending, codeWindowStart: now, codesInWindow: 1 }
      });
    }
    if (reserved.count === 0) {
      throw new HttpException("Too many codes. Wait a minute, or try again tomorrow.", HttpStatus.TOO_MANY_REQUESTS);
    }

    const title = "Confirm your email";
    const explanation = `Enter this code in Settings to get production alerts by email. It works for ${CODE_TTL_MINUTES} minutes.`;
    const ignore = "If you did not ask for it, ignore this email.";
    try {
      await this.email.send({
        to: email,
        subject: `${code} is your Solar Intelligence code`,
        text: `${title}\n\n${code}\n\n${explanation}\n${ignore}`,
        html: emailHtml(
          title,
          `<p style="margin:16px 0;font-size:32px;font-weight:bold;letter-spacing:6px">${code}</p>
<p style="margin:0">${explanation}</p>
<p style="margin:8px 0 0;font-size:14px;color:#5b6675">${ignore}</p>`
        )
      });
    } catch (error) {
      this.logger.warn(`Confirmation email failed: ${describeError(error)}`);
      // No pause after a failure; the daily number still counts.
      await this.prisma.notificationSettings.updateMany({
        where: { userId, codeHash: pending.codeHash },
        data: { codeHash: null, codeSentAt: null }
      });
      throw new BadGatewayException("The email could not be sent. Try again later.");
    }
    return { sentTo: email };
  }

  /** Check the code; the right one confirms the address and turns alerts on. */
  async confirm(userId: string, code: string, now: Date = new Date()): Promise<NotificationSettingsView> {
    const invalid = () => new BadRequestException("That code is wrong or expired. Check it, or send a new one.");
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { email: true, notificationSettings: { select: { codeHash: true } } }
    });
    const codeHash = user.notificationSettings?.codeHash;
    if (!codeHash) throw invalid();
    // Count the attempt before comparing, so parallel guesses cannot exceed the limit.
    const attempt = await this.prisma.notificationSettings.updateMany({
      where: { userId, codeHash, codeEmail: user.email, codeExpiresAt: { gt: now }, codeAttempts: { lt: MAX_CODE_ATTEMPTS } },
      data: { codeAttempts: { increment: 1 } }
    });
    if (attempt.count === 0) throw invalid();
    if (!timingSafeEqual(Buffer.from(codeHash), Buffer.from(this.hash(userId, user.email, code)))) throw invalid();
    await this.prisma.notificationSettings.update({
      where: { userId },
      data: { verifiedEmail: user.email, productionAlertEmail: true, codeHash: null, codeEmail: null, codeExpiresAt: null }
    });
    return this.get(userId);
  }

  /** Keyed: a leaked table must not let anyone try the million possible codes. */
  private hash(userId: string, email: string, code: string): string {
    return createHmac("sha256", this.secret).update(`email-code|${userId}|${email}|${code}`).digest("hex");
  }
}
