import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createTransport, type Transporter } from "nodemailer";
import { EmailSendError, type EmailFailure, type EmailMessage, type EmailSender } from "./email-sender.interface";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);
const CONNECT_TIMEOUT_MS = 10_000;
/** Long, because some servers scan a message before they accept it, and giving up early sends it twice. */
const SOCKET_TIMEOUT_MS = 5 * 60_000;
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
    if (!this.transport) throw new EmailSendError("email is not configured", "server");
    try {
      await this.transport.sendMail({ from: this.from, ...message });
    } catch (error) {
      throw toSendError(error);
    }
  }
}

/** The error's own text can hold the recipient's address, so only its codes are kept. */
export function toSendError(error: unknown): EmailSendError {
  const { code, responseCode, command, timeoutType } = (error ?? {}) as Record<string, unknown>;
  const status = typeof responseCode === "number" ? responseCode : null;
  let failure: EmailFailure = "server";
  if (timeoutType === "SOCKET_TIMEOUT") failure = "timeout";
  // Only an answer to RCPT TO is about the recipient. The same error code also
  // covers a refused sender address and a used-up sending quota.
  else if (command === "RCPT TO" && status !== null) failure = status >= 500 ? "recipient_refused" : "recipient_later";
  return new EmailSendError(`SMTP ${typeof code === "string" ? code : "error"}${status ? ` ${status}` : ""}`, failure);
}
