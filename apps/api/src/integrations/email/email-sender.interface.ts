export interface EmailMessage {
  /** One address. */
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Outgoing email. Callers keep their own retry; a failed send throws. */
export interface EmailSender {
  /** False when the server has no mail account configured. */
  isConfigured(): boolean;
  send(message: EmailMessage): Promise<void>;
}

export const EMAIL_SENDER = Symbol("EMAIL_SENDER");
