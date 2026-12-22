import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createTransport, type Transporter } from "nodemailer";
import { EmailSendError, type EmailMessage, type EmailSender } from "./email-sender.interface";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);
const CONNECT_TIMEOUT_MS = 10_000;
const SOCKET_TIMEOUT_MS = 20_000;
const IMPLICIT_TLS_PORT = 465;

interface EmailConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  from: string;
}

/** Any SMTP server: Gmail with an app password, or a mail provider's relay. */
@Injectable()
export class SmtpEmailSender implements EmailSender {
  private readonly transport: Transporter | null;
  private readonly from: string;

  constructor(config: ConfigService) {
    const email = config.get<EmailConfig>("app.email");
    this.from = email?.from ?? "";
    this.transport = email?.host
      ? createTransport({
          host: email.host,
          port: email.port,
          secure: email.port === IMPLICIT_TLS_PORT,
          // The login and the message never travel unencrypted, except to this machine.
          requireTLS: !LOOPBACK_HOSTS.has(email.host),
          auth: email.user ? { user: email.user, pass: email.password } : undefined,
          connectionTimeout: CONNECT_TIMEOUT_MS,
          greetingTimeout: CONNECT_TIMEOUT_MS,
          socketTimeout: SOCKET_TIMEOUT_MS,
          disableFileAccess: true,
          disableUrlAccess: true
        })
      : null;
  }

  get enabled(): boolean {
    return this.transport !== null;
  }

  async send(message: EmailMessage): Promise<void> {
    if (!this.transport) throw new EmailSendError("email is not configured", false);
    try {
      await this.transport.sendMail({ from: this.from, ...message });
    } catch (error) {
      throw toSendError(error);
    }
  }
}

/** The error's own text can hold the recipient's address, so only its codes are kept. */
export function toSendError(error: unknown): EmailSendError {
  const { code, responseCode } = (error ?? {}) as { code?: unknown; responseCode?: unknown };
  const status = typeof responseCode === "number" ? responseCode : null;
  // 5xx on login is our configuration, not this message.
  const permanent = status !== null && status >= 500 && (code === "EENVELOPE" || code === "EMESSAGE");
  return new EmailSendError(`SMTP ${typeof code === "string" ? code : "error"}${status ? ` ${status}` : ""}`, permanent);
}
