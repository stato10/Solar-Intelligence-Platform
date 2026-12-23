import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHmac, randomInt } from "node:crypto";
import { describeError } from "../common/describe-error";
import { PrismaService } from "../prisma/prisma.service";
import type { UpdateNotificationSettingsDto } from "./dto/update-notification-settings.dto";
import { EMAIL_SENDER, EmailSendError, type EmailSender } from "./email/email-sender.interface";
import { verificationEmail } from "./email/verification.email";

const CODE_VALID_MINUTES = 15;
const MAX_CODE_ATTEMPTS = 5;
const RESEND_AFTER_MS = 60_000;
const CODE_WINDOW_MS = 24 * 60 * 60_000;
const MAX_CODES_PER_WINDOW = 5;

const DEFAULTS = { quietHoursEnabled: true, quietStart: "21:00", quietEnd: "07:00" };

export interface NotificationSettingsView {
  email: string;
  /** False when this server cannot send email at all. */
  emailAvailable: boolean;
  emailVerified: boolean;
  /** A code was sent and can still be entered. */
  codePending: boolean;
  emailAlerts: boolean;
  quietHoursEnabled: boolean;
  quietStart: string;
  quietEnd: string;
}

/**
 * The owner's notification settings and the confirmation of their address.
 * Accounts are created without checking the address, so no alert goes to one
 * that has not returned a code (ADR-0015).
 */
@Injectable()
export class NotificationSettingsService {
  private readonly logger = new Logger(NotificationSettingsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Inject(EMAIL_SENDER) private readonly emailSender: EmailSender
  ) {}

  async get(userId: string, now: Date = new Date()): Promise<NotificationSettingsView> {
    const user = await this.loadUser(userId);
    const stored = user.notificationSettings;
    const emailVerified = stored?.verifiedEmail === user.email;
    return {
      email: user.email,
      emailAvailable: this.emailSender.enabled,
      emailVerified,
      codePending:
        !!stored?.codeHash && !!stored.codeExpiresAt && stored.codeExpiresAt > now && stored.codeAttempts < MAX_CODE_ATTEMPTS,
      emailAlerts: emailVerified && stored?.emailAlerts === true,
      quietHoursEnabled: stored?.quietHoursEnabled ?? DEFAULTS.quietHoursEnabled,
      quietStart: stored?.quietStart ?? DEFAULTS.quietStart,
      quietEnd: stored?.quietEnd ?? DEFAULTS.quietEnd
    };
  }

  async update(userId: string, changes: UpdateNotificationSettingsDto): Promise<NotificationSettingsView> {
    if (changes.emailAlerts && !(await this.get(userId)).emailVerified) {
      throw new ConflictException("Confirm your email address first.");
    }
    const data = {
      emailAlerts: changes.emailAlerts,
      quietHoursEnabled: changes.quietHoursEnabled,
      quietStart: changes.quietStart,
      quietEnd: changes.quietEnd
    };
    await this.prisma.notificationSettings.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    return this.get(userId);
  }

  async sendCode(userId: string, now: Date = new Date()): Promise<{ sent: true; validMinutes: number }> {
    if (!this.emailSender.enabled) {
      throw new ServiceUnavailableException("Email is not set up on this server.");
    }
    const { email } = await this.loadUser(userId);
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const codeHash = this.hashCode(userId, email, code);
    await this.reserveCode(userId, codeHash, now);
    try {
      await this.emailSender.send({ to: email, ...verificationEmail(code, CODE_VALID_MINUTES) });
    } catch (error) {
      this.logger.warn(`Confirmation email failed: ${describeError(error)}`);
      // Nothing went out, so the owner may try again at once. After a timeout it
      // may have, so that code stays. A newer request's code is never touched.
      if (!(error instanceof EmailSendError && error.failure === "timeout")) {
        await this.prisma.notificationSettings.updateMany({
          where: { userId, codeHash },
          data: { codeHash: null, codeSentAt: null, codesInWindow: { decrement: 1 } }
        });
      }
      throw new BadGatewayException("The email could not be sent. Try again later.");
    }
    return { sent: true, validMinutes: CODE_VALID_MINUTES };
  }

  /** A correct code confirms the address and turns email alerts on. */
  async confirmCode(userId: string, code: string, now: Date = new Date()): Promise<NotificationSettingsView> {
    const { email } = await this.loadUser(userId);
    // Count the attempt before checking it, so parallel guesses cannot exceed the limit.
    const attempt = await this.prisma.notificationSettings.updateMany({
      where: { userId, codeHash: { not: null }, codeExpiresAt: { gt: now }, codeAttempts: { lt: MAX_CODE_ATTEMPTS } },
      data: { codeAttempts: { increment: 1 } }
    });
    if (attempt.count === 0) throw new BadRequestException("This code is no longer valid. Send a new one.");
    // Matching on the hash uses the code up in the same statement.
    const confirmed = await this.prisma.notificationSettings.updateMany({
      where: { userId, codeHash: this.hashCode(userId, email, code) },
      data: { verifiedEmail: email, emailAlerts: true, codeHash: null, codeExpiresAt: null }
    });
    if (confirmed.count === 0) throw new BadRequestException("That code is not right. Check the email and try again.");
    return this.get(userId);
  }

  /** Stores the code if the account is within its sending limits; both checks are in the update itself. */
  private async reserveCode(userId: string, codeHash: string, now: Date): Promise<void> {
    await this.prisma.notificationSettings.upsert({ where: { userId }, create: { userId }, update: {} });
    await this.prisma.notificationSettings.updateMany({
      where: {
        userId,
        OR: [{ codeWindowStart: null }, { codeWindowStart: { lte: new Date(now.getTime() - CODE_WINDOW_MS) } }]
      },
      data: { codeWindowStart: now, codesInWindow: 0 }
    });
    const reserved = await this.prisma.notificationSettings.updateMany({
      where: {
        userId,
        codesInWindow: { lt: MAX_CODES_PER_WINDOW },
        OR: [{ codeSentAt: null }, { codeSentAt: { lte: new Date(now.getTime() - RESEND_AFTER_MS) } }]
      },
      data: {
        codeHash,
        codeExpiresAt: new Date(now.getTime() + CODE_VALID_MINUTES * 60_000),
        codeAttempts: 0,
        codeSentAt: now,
        codesInWindow: { increment: 1 }
      }
    });
    if (reserved.count === 0) {
      throw new HttpException(
        "Wait a minute before asking for another code. An account can get 5 codes a day.",
        HttpStatus.TOO_MANY_REQUESTS
      );
    }
  }

  /** Bound to the account and address, and keyed: six digits alone are quickly reversed from a plain hash. */
  private hashCode(userId: string, email: string, code: string): string {
    return createHmac("sha256", this.config.getOrThrow<string>("JWT_SECRET"))
      .update(`email-code:${userId}:${email}:${code}`)
      .digest("hex");
  }

  private async loadUser(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, notificationSettings: true }
    });
    if (!user) throw new NotFoundException("User not found");
    return user;
  }
}
