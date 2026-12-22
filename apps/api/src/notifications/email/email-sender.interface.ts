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

/**
 * - `server`: connection, login, sender or quota; other messages would fail too.
 * - `timeout`: like `server`, but the message may have been accepted.
 * - `recipient_later`: this mailbox cannot take mail now (full, greylisted).
 * - `recipient_refused`: this address does not take mail; trying again will not help.
 */
export type EmailFailure = "server" | "timeout" | "recipient_later" | "recipient_refused";

export class EmailSendError extends Error {
  constructor(
    /** Safe to log: codes only, never the address or the server's reply. */
    message: string,
    readonly failure: EmailFailure
  ) {
    super(message);
    this.name = "EmailSendError";
  }
}
