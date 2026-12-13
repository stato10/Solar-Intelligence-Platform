import { attributeLoss, LossEngine, type LossEvaluationInput } from "./loss.engine";

const base: LossEvaluationInput = {
  mode: "real",
  expectedKwh: 40,
  actualKwh: 30,
  selfConsumptionRatio: 0.5,
  tariff: { currency: "ILS", importRate: 0.6, exportRate: 0.2 },
  factors: { radiation: 1, cloud: 0.9, temperature: 0.95, dust: 0.98, soiling: 0.96 },
  hasHistoricalData: true
};

describe("attributeLoss", () => {
  it("splits the gap into weather error and equipment correction that add up", () => {
    const a = attributeLoss(base);
    // 40 x 0.9 x 0.95 = 34.2 expected after weather; 5.8 weather, 4.2 equipment.
    expect(a).toEqual({
      method: "weather-adjusted-baseline",
      equipmentBasis: "measured",
      weatherAdjustedExpectedKwh: 34.2,
      weatherErrorKwh: 5.8,
      equipmentCorrectionKwh: 4.2,
      weatherErrorIls: 2.32, // blended rate 0.4
      equipmentCorrectionIls: 1.68
    });
    expect(a.weatherErrorKwh + a.equipmentCorrectionKwh).toBeCloseTo(base.expectedKwh - base.actualKwh, 9);
  });

  it("puts a cloudy day on the weather, not the panels", () => {
    const a = attributeLoss({ ...base, actualKwh: 20, factors: { ...base.factors, cloud: 0.5, temperature: 1 } });
    expect(a.weatherErrorKwh).toBe(20);
    expect(a.equipmentCorrectionKwh).toBe(0);
  });

  it("ignores the instantaneous radiation factor (night-time GHI = 0 must not erase the baseline)", () => {
    const night = attributeLoss({ ...base, factors: { ...base.factors, radiation: 0 } });
    expect(night).toEqual(attributeLoss(base));
  });

  it("reports outperformance as a negative equipment correction", () => {
    const a = attributeLoss({ ...base, actualKwh: 45 });
    expect(a.weatherErrorKwh).toBe(5.8);
    expect(a.equipmentCorrectionKwh).toBe(-10.8);
    expect(a.equipmentCorrectionIls).toBe(-4.32);
  });

  it("marks the equipment part as modelled when actual production is an estimate", () => {
    expect(attributeLoss({ ...base, mode: "estimated" }).equipmentBasis).toBe("modelled");
  });

  it("clamps factors outside 0..1", () => {
    const a = attributeLoss({ ...base, factors: { ...base.factors, cloud: 1.4, temperature: Number.NaN } });
    expect(a.weatherAdjustedExpectedKwh).toBe(40);
    expect(attributeLoss({ ...base, factors: { ...base.factors, cloud: -1 } }).weatherAdjustedExpectedKwh).toBe(0);
  });
});

describe("LossEngine", () => {
  it("keeps the existing totals and adds the attribution", () => {
    const result = new LossEngine().calculateLoss(base);
    expect(result?.totalLossKwh).toBe(10);
    expect(result?.totalMoneyLossIls).toBe(4);
    expect(result?.attribution.equipmentCorrectionKwh).toBe(4.2);
  });

  it.each([
    [{ mode: "forecast" as const }],
    [{ expectedKwh: Number.NaN }],
    [{ expectedKwh: -1 }],
    [{ actualKwh: Number.NaN }]
  ])("returns null for %j", (override) => {
    expect(new LossEngine().calculateLoss({ ...base, ...override })).toBeNull();
  });
});
