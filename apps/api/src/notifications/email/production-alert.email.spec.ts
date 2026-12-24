import type { ProductionAlertView } from "../../performance/production-alert.view";
import { productionAlertEmail } from "./production-alert.email";

const alert: ProductionAlertView = {
  id: "a", kind: "single_day_drop", severity: "moderate", since: "2026-12-20", lastDate: "2026-12-21", evidenceDays: 2,
  expectedKwh: 48.2, actualKwh: 39.4, dropPercent: 18.3, lostKwh: 8.8, affectedDaysPerMonth: 30,
  irradianceSource: "open_meteo", money: { currency: "ILS", perDay: 4.4, perMonth: 132, selfUsePercent: 40, selfUseSource: "default" }
};

describe("productionAlertEmail", () => {
  it("carries the whole alert in both text and HTML", () => {
    const mail = productionAlertEmail("Home", alert, "https://app.example.com");
    expect(mail.subject).toBe("Unusual drop in production: Home, 18.3% below expected");
    for (const part of ["48.2 kWh", "39.4 kWh", "18.3%", "8.8 kWh a day", "₪4.40", "₪132.00", "since 20 Dec, average of 2 clear days", "early warning", "our estimate that about 40%"]) {
      expect(mail.text).toContain(part);
      expect(mail.html).toContain(part);
    }
    expect(mail.html).toContain('href="https://app.example.com/alerts"');
  });

  it("does not guess money, and does not link to the reader's own device", () => {
    const mail = productionAlertEmail("Home", { ...alert, money: null }, "http://localhost:3001");
    expect(mail.text).toContain("Add your tariff");
    expect(mail.text).not.toContain("loss per");
    expect(mail.text + mail.html).not.toContain("localhost");
    expect(productionAlertEmail("Home", alert, "").html).not.toContain("<a ");
  });

  it("treats the site name as text", () => {
    const mail = productionAlertEmail('<img src=x>\r\nBcc: a@b.c "roof"', alert, "");
    expect(mail.html).not.toContain("<img");
    expect(mail.subject).not.toMatch(/[\r\n]/);
  });

  it("says when a drop is lasting, and credits CAMS data", () => {
    const mail = productionAlertEmail(
      "Home", { ...alert, kind: "persistent_underperformance", since: "2026-12-08", evidenceDays: 6, irradianceSource: "cams" }, ""
    );
    expect(mail.subject).toMatch(/is lasting/);
    expect(mail.text).toContain("since 8 Dec, average of 6 clear days");
    expect(mail.text).not.toContain("early warning");
    expect(mail.text).toContain("Copernicus Atmosphere Monitoring Service information 2026");
  });
});
