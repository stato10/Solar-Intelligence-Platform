import type { ProductionAlertView } from "../performance/production-alert.view";
import { productionAlertEmail } from "./production-alert.email";

const alert: ProductionAlertView = {
  id: "a", kind: "single_day_drop", severity: "moderate", since: "2026-12-21", lastDate: "2026-12-21", evidenceDays: 1,
  expectedKwh: 48.2, actualKwh: 39.4, dropPercent: 18.3, lostKwh: 8.8, affectedDaysPerMonth: 30, irradianceSource: "open_meteo",
  money: { currency: "ILS", perDay: 4.4, perMonth: 132 }
};
const build = (over: Partial<ProductionAlertView> = {}, siteName = "Home") =>
  productionAlertEmail({ to: "o@example.com", siteName, alert: { ...alert, ...over }, webAppUrl: "https://app.example.com" });

describe("productionAlertEmail", () => {
  it("carries the brief's figures in both versions", () => {
    const mail = build();
    expect(mail.subject).toBe("Unusual drop in production: Home");
    for (const part of [mail.text, mail.html]) {
      for (const figure of ["48.2 kWh", "39.4 kWh", "18.3%", "8.8 kWh a day", "₪4.40", "₪132.00", "Measured on 21 Dec", "one day so far"]) {
        expect(part).toContain(figure);
      }
      expect(part).toContain("https://app.example.com/alerts");
      expect(part).toContain("https://app.example.com/settings#notifications");
    }
  });

  it("shows no money without a tariff and no one-day caution for a pattern", () => {
    const { text } = build({ money: null, kind: "gradual_decline", since: "2026-12-08", evidenceDays: 6 });
    expect(text).not.toContain("loss per");
    expect(text).toContain("Since 8 Dec, average of 6 clear days");
    expect(text).not.toContain("one day so far");
  });

  it("credits Copernicus when its data was used", () => {
    expect(build().text).not.toContain("Copernicus");
    expect(build({ irradianceSource: "cams" }).text).toContain("Copernicus Atmosphere Monitoring Service information 2026");
  });

  it("treats the site name as plain text on one line", () => {
    const { subject, html } = build({}, `<img src=x>\r\nBcc: x@y.com ${"z".repeat(200)}`);
    expect(subject).not.toMatch(/[\r\n]/);
    expect(subject.length).toBeLessThan(120);
    expect(html).not.toContain("<img");
  });
});
