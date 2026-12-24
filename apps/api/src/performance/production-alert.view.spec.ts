import { toProductionAlertView } from "./production-alert.view";

const alert = {
  id: "a1",
  kind: "single_day_drop" as const,
  since: new Date("2026-12-21T00:00:00Z"),
  lastDate: new Date("2026-12-21T00:00:00Z"),
  expectedKwh: 48.2,
  actualKwh: 39.4,
  evidenceDays: 1,
  affectedDaysPerMonth: 30,
  irradianceSource: "open_meteo" as const
};

describe("toProductionAlertView", () => {
  it("gives the brief's figures", () => {
    // 0.7 x 0.6 + 0.3 x 0.2667 = 0.5 per kWh.
    const view = toProductionAlertView(alert, { currency: "ILS", importRate: 0.6, exportRate: 0.08 / 0.3, selfUsePercent: 70, selfUseSource: "measured" });
    expect(view).toMatchObject({
      expectedKwh: 48.2, actualKwh: 39.4, lostKwh: 8.8, dropPercent: 18.3, severity: "moderate", since: "2026-12-21",
      money: { currency: "ILS", perDay: 4.4, perMonth: 132 }
    });
  });

  it("values the loss with the site's share", () => {
    const rates = { currency: "ILS", importRate: 0.6, exportRate: 0.1, selfUseSource: "estimated" as const };
    // 8.8 kWh x (0.4 x 0.6 + 0.6 x 0.1), x 0.1 and x 0.6.
    expect(toProductionAlertView(alert, { ...rates, selfUsePercent: 40 }).money?.perDay).toBe(2.64);
    expect(toProductionAlertView(alert, { ...rates, selfUsePercent: 0 }).money?.perDay).toBe(0.88);
    expect(toProductionAlertView(alert, { ...rates, selfUsePercent: 100 }).money?.perDay).toBe(5.28);
  });

  it("never guesses money without a tariff", () => {
    expect(toProductionAlertView(alert, null).money).toBeNull();
  });

  it("projects the month over the affected days and rates severity", () => {
    const outage = toProductionAlertView(
      { ...alert, kind: "repeated_outages", actualKwh: 38.2, affectedDaysPerMonth: 3 },
      { currency: "ILS", importRate: 0.5, exportRate: 0.5, selfUsePercent: 40, selfUseSource: "default" }
    );
    expect(outage.money).toEqual({ currency: "ILS", perDay: 5, perMonth: 15, selfUsePercent: 40, selfUseSource: "default" });
    expect(outage.severity).toBe("high");
    expect(toProductionAlertView({ ...alert, actualKwh: 30 }, null).severity).toBe("high");
    expect(toProductionAlertView({ ...alert, actualKwh: 45 }, null).severity).toBe("low");
  });
});
