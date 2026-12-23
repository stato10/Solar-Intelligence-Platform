import type { EmailMessage } from "./email-sender.interface";
import { emailPage, paragraph } from "./email-layout";

export function verificationEmail(code: string, validMinutes: number): Omit<EmailMessage, "to"> {
  const title = "Confirm your email for solar alerts";
  const intro = "Enter this code in Settings → Notifications to get an email when your solar production drops:";
  const outro = `The code works for ${validMinutes} minutes. If you did not ask for it, ignore this email and nothing will be sent.`;
  return {
    subject: `${code} is your Solar Intelligence code`,
    text: `${title}\n\n${intro}\n\n${code}\n\n${outro}\n`,
    html: emailPage(
      title,
      `${paragraph(intro)}<p style="margin:16px 0;font-size:32px;font-weight:bold;letter-spacing:6px">${code}</p>${paragraph(outro)}`
    )
  };
}
