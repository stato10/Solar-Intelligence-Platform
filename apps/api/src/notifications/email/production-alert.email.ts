import type { ProductionAlertView } from "../../performance/production-alert.view";
import { alertAdvice, alertCredit } from "./alert-wording";
import { emailPage, escapeHtml, paragraph, singleLine } from "./email-layout";
import type { EmailMessage } from "./email-sender.interface";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

const kwh = (value: number) => `${value.toFixed(1)} kWh`;
const shortDate = (date: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

function money(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`; // not an ISO code
  }
}

/** A link to this computer is dead on the phone the email is read on. */
function publicAlertsUrl(webAppUrl: string): string | null {
  if (!webAppUrl || LOOPBACK_HOSTS.has(new URL(webAppUrl).hostname)) return null;
  return `${webAppUrl}/alerts`;
}

/** The whole alert, so it can be acted on without opening the app. */
export function productionAlertEmail(
  siteName: string,
  alert: ProductionAlertView,
  webAppUrl: string
): Omit<EmailMessage, "to"> {
  const site = singleLine(siteName);
  const oneDay = alert.evidenceDays === 1;
  const title = alert.kind === "single_day_drop" ? "Unusual drop in production" : "The drop in production is lasting";
  const period = oneDay
    ? `${site}, measured on ${shortDate(alert.lastDate)}`
    : `${site}, since ${shortDate(alert.since)}, average of ${alert.evidenceDays} clear days`;
  const figures: [string, string][] = [
    ["Expected in that weather", kwh(alert.expectedKwh)],
    ["Produced", kwh(alert.actualKwh)],
    ["Drop", `${alert.dropPercent.toFixed(1)}%`],
    ["Energy lost", `${kwh(alert.lostKwh)} a day`]
  ];
  if (alert.money) {
    figures.push(
      ["Estimated loss per day", money(alert.money.perDay, alert.money.currency)],
      ["Possible loss per month", money(alert.money.perMonth, alert.money.currency)]
    );
  }
  const notes = [alertAdvice(alert)];
  if (alert.kind === "single_day_drop") notes.push("This is an early warning. We will email you again only if it lasts.");
  if (alert.money?.selfUseSource === "default" || alert.money?.selfUseSource === "estimated") {
    notes.push(`The amounts are based on our estimate that about ${alert.money.selfUsePercent}% of your solar is used at home.`);
  }
  if (!alert.money) notes.push("Add your tariff in Settings to see what this costs you.");
  const url = publicAlertsUrl(webAppUrl);
  const footer = [
    alertCredit(alert),
    "You get this because email alerts are on. Turn them off in Settings → Notifications."
  ].filter((line): line is string => line !== null);

  const rows = figures
    .map(
      ([label, value]) =>
        `<tr><td style="padding:8px 0;border-bottom:1px solid #e4e7eb;color:#52606d">${label}</td>` +
        `<td style="padding:8px 0;border-bottom:1px solid #e4e7eb;text-align:right;font-weight:bold">${escapeHtml(value)}</td></tr>`
    )
    .join("");
  const button = url
    ? `<p style="margin:20px 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#1f2933;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px">Open the alert</a></p>`
    : "";
  return {
    subject: `${title}: ${site}, ${alert.dropPercent.toFixed(1)}% below expected`,
    text: [
      title, period, "", ...figures.map(([label, value]) => `${label}: ${value}`), "", ...notes,
      ...(url ? ["", `Open the alert: ${url}`] : []), "", ...footer, ""
    ].join("\n"),
    html: emailPage(
      title,
      `${paragraph(period)}<table role="presentation" style="width:100%;border-collapse:collapse">${rows}</table>` +
        `${notes.map(paragraph).join("")}${button}` +
        `<p style="margin:20px 0 0;font-size:14px;color:#52606d">${footer.map(escapeHtml).join("<br>")}</p>`
    )
  };
}
