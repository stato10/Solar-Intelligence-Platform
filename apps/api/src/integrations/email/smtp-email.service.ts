import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createTransport, type Transporter } from "nodemailer";
import type { EmailMessage, EmailSender } from "./email-sender.interface";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1"]);
const IMPLICIT_TLS_PORT = 465;
const STEP_TIMEOUT_MS = 8_000;

interface EmailConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  from: string;
}

/** Any SMTP account: Gmail with an app password, Brevo, a local test server. */
@Injectable()
export class SmtpEmailService implements EmailSender {
  private readonly from: string;
  private readonly transport: Transporter | null;

  constructor(config: ConfigService) {
    const email = config.getOrThrow<EmailConfig>("app.email");
    this.from = email.from;
    this.transport = email.host
      ? createTransport({
          host: email.host,
          port: email.port,
          secure: email.port === IMPLICIT_TLS_PORT,
          // Never send the password or an owner's data in clear text, except to this machine.
          requireTLS: !LOOPBACK.has(email.host),
          ...(email.user ? { auth: { user: email.user, pass: email.password } } : {}),
          dnsTimeout: STEP_TIMEOUT_MS,
          connectionTimeout: STEP_TIMEOUT_MS,
          greetingTimeout: STEP_TIMEOUT_MS,
          socketTimeout: STEP_TIMEOUT_MS,
          disableFileAccess: true,
          disableUrlAccess: true
        })
      : null;
  }

  isConfigured(): boolean {
    return this.transport !== null;
  }

  async send({ to, subject, text, html }: EmailMessage): Promise<void> {
    if (!this.transport) throw new Error("Email is not configured");
    // An address object is one recipient, never parsed as a list.
    await this.transport.sendMail({ from: this.from, to: { name: "", address: to }, subject, text, html });
  }
}
