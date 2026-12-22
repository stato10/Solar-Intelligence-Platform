export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Outgoing email. An HTTP API provider can replace SMTP without touching the callers. */
export interface EmailSender {
  /** False when the server has no email configured. */
  readonly enabled: boolean;
  /** Throws EmailSendError. */
  send(message: EmailMessage): Promise<void>;
}

export const EMAIL_SENDER = Symbol("EMAIL_SENDER");

export class EmailSendError extends Error {
  constructor(
    /** Safe to log: codes only, never the address or the server's reply. */
    message: string,
    /** The server refused this message; sending it again will not help. */
    readonly permanent: boolean
  ) {
    super(message);
    this.name = "EmailSendError";
  }
}
