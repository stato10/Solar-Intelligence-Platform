import type { EmailMessage } from "../integrations/email/email-sender.interface";
import type { ProductionAlertView } from "../performance/production-alert.view";
import { emailHtml, escapeHtml } from "./email-layout";
import { productionAlertAdvice } from "./production-alert-advice";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MAX_SITE_NAME = 80;

const shortDate = (isoDate: string) => `${Number(isoDate.slice(8, 10))} ${MONTHS[Number(isoDate.slice(5, 7)) - 1]}`;
const kwh = (value: number) => `${value.toFixed(1)} kWh`;

function money(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-IL", { style: "currency", currency }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`; // not an ISO currency code
  }
}

/** One line of plain text: names are typed by users and end up in the subject. */
function oneLine(value: string): string {
  const line = value.replace(/\p{C}+/gu, " ").replace(/\s+/g, " ").trim();
  return line.length > MAX_SITE_NAME ? `${line.slice(0, MAX_SITE_NAME - 1)}…` : line;
}

/** The alert card (ADR-0014) as an email: same figures, same caution about causes. */
export function productionAlertEmail(input: {
  to: string;
  siteName: string;
  alert: ProductionAlertView;
  webAppUrl: string;
}): EmailMessage {
  const { to, alert, webAppUrl } = input;
  const siteName = oneLine(input.siteName);
  const title = "Unusual drop in production";
  const oneDay = alert.evidenceDays === 1;
  const period = oneDay
    ? `Measured on ${shortDate(alert.lastDate)}`
    : `Since ${shortDate(alert.since)}, average of ${alert.evidenceDays} clear days`;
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
  const advice = productionAlertAdvice(alert);
  const caveat = oneDay ? "This is one day so far. The alert closes by itself if the next clear day is normal." : null;
  const credit =
    alert.irradianceSource === "cams"
      ? `Irradiance: contains modified Copernicus Atmosphere Monitoring Service information ${alert.lastDate.slice(0, 4)}.`
      : null;
  const alertsUrl = `${webAppUrl}/alerts`;
  const settingsUrl = `${webAppUrl}/settings#notifications`;
  const footer = "You get one email per alert because you turned on email alerts.";

  const text = [
    title,
    `${siteName}. ${period}.`,
    "",
    ...figures.map(([label, value]) => `${label}: ${value}`),
    "",
    advice,
    ...(caveat ? [caveat] : []),
    "",
    `See the alert: ${alertsUrl}`,
    ...(credit ? ["", credit] : []),
    "",
    `${footer} Turn them off: ${settingsUrl}`
  ].join("\n");

  const muted = "font-size:14px;color:#5b6675";
  const rows = figures
    .map(
      ([label, value]) =>
        `<tr><td style="padding:8px 8px 8px 0;border-bottom:1px solid #e6e9ee;color:#5b6675">${escapeHtml(label)}</td>` +
        `<td style="padding:8px 0;border-bottom:1px solid #e6e9ee;text-align:right;font-weight:bold;white-space:nowrap">${escapeHtml(value)}</td></tr>`
    )
    .join("");
  const html = emailHtml(
    title,
    `<p style="margin:0 0 16px;${muted}">${escapeHtml(siteName)}. ${escapeHtml(period)}.</p>
<table role="presentation" width="100%" style="border-collapse:collapse">${rows}</table>
<p style="margin:20px 0 0">${escapeHtml(advice)}</p>
${caveat ? `<p style="margin:8px 0 0;${muted}">${escapeHtml(caveat)}</p>` : ""}
<p style="margin:24px 0"><a href="${escapeHtml(alertsUrl)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#1d4ed8;color:#ffffff;text-decoration:none;font-weight:bold">See the alert</a></p>
${credit ? `<p style="margin:0 0 8px;font-size:12px;color:#5b6675">${escapeHtml(credit)}</p>` : ""}
<p style="margin:0;${muted}">${footer} <a href="${escapeHtml(settingsUrl)}" style="color:#1d4ed8">Turn them off</a></p>`
  );
  return { to, subject: `${title}: ${siteName}`, text, html };
}
