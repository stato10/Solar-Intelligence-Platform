import { attributeLoss, clampRatio, LossEngine, type LossAttribution, type LossEvaluationInput } from "./loss.engine";

const base: LossEvaluationInput = {
  mode: "real",
  expectedKwh: 40,
  actualKwh: 30,
  selfConsumptionRatio: 0.5,
  tariff: { currency: "ILS", importRate: 0.6, exportRate: 0.2 },
  factors: { radiation: 1, cloud: 0.9, temperature: 0.95, dust: 0.98, soiling: 0.96 },
  hasHistoricalData: true,
  weatherSource: "observed"
};

function split(input: LossEvaluationInput = base): LossAttribution {
  const result = attributeLoss(input, clampRatio(input.selfConsumptionRatio));
  if (!result.available) throw new Error(`unavailable: ${result.reason}`);
  return result;
}

describe("attributeLoss", () => {
  it("splits the gap into weather error and equipment correction that add up", () => {
    // 40 x 0.9 x 0.95 = 34.2 expected after weather; 5.8 weather, 4.2 equipment.
    expect(split()).toEqual({
      available: true,
      method: "weather-adjusted-baseline",
      weatherBasis: "current_snapshot",
      confidence: "low",
      weatherAdjustedExpectedKwh: 34.2,
      weatherErrorKwh: 5.8,
      equipmentCorrectionKwh: 4.2,
      weatherErrorIls: 2.32, // blended rate 0.4
      equipmentCorrectionIls: 1.68
    });
  });

  it("puts a cloudy day on the weather, not the panels", () => {
    const a = split({ ...base, actualKwh: 20, factors: { ...base.factors, cloud: 0.5, temperature: 1 } });
    expect(a.weatherErrorKwh).toBe(20);
    expect(a.equipmentCorrectionKwh).toBe(0);
  });

  it("ignores the instantaneous radiation factor (night-time GHI = 0 must not erase the baseline)", () => {
    expect(split({ ...base, factors: { ...base.factors, radiation: 0 } })).toEqual(split());
  });

  it("reports outperformance as a negative equipment correction", () => {
    const a = split({ ...base, actualKwh: 45 });
    expect(a.weatherErrorKwh).toBe(5.8);
    expect(a.equipmentCorrectionKwh).toBe(-10.8);
    expect(a.weatherErrorIls + a.equipmentCorrectionIls).toBeCloseTo(-2, 9);
  });

  it.each([
    [{ mode: "estimated" as const }, "no_telemetry"],
    [{ weatherSource: "defaulted" as const }, "weather_defaulted"],
    [{ weatherSource: undefined }, "weather_defaulted"],
    [{ factors: { ...base.factors, cloud: Number.NaN } }, "weather_unknown"],
    [{ factors: { ...base.factors, temperature: Number.POSITIVE_INFINITY } }, "weather_unknown"]
  ])("is unavailable for %j (%s)", (override, reason) => {
    expect(attributeLoss({ ...base, ...override }, 0.5)).toEqual({ available: false, reason });
  });

  it("clamps out-of-range factors", () => {
    expect(split({ ...base, factors: { ...base.factors, cloud: 1.4, temperature: 1 } }).weatherAdjustedExpectedKwh).toBe(40);
    expect(split({ ...base, factors: { ...base.factors, cloud: -1 } }).weatherAdjustedExpectedKwh).toBe(0);
  });
});

describe("LossEngine", () => {
  it("keeps the existing totals and adds the attribution", () => {
    const result = new LossEngine().calculateLoss(base);
    expect(result?.totalLossKwh).toBe(10);
    expect(result?.totalMoneyLossIls).toBe(4);
    expect(result?.attribution).toMatchObject({ available: true, equipmentCorrectionKwh: 4.2 });
  });

  it("uses one clamped self-consumption ratio, so the parts add up to the total exactly", () => {
    for (const selfConsumptionRatio of [1.7, -0.3, 0.37, Number.NaN]) {
      const result = new LossEngine().calculateLoss({ ...base, selfConsumptionRatio, expectedKwh: 41.237, actualKwh: 29.113 });
      const a = result?.attribution;
      if (!a?.available) throw new Error("expected an attribution");
      expect(Math.round((a.weatherErrorIls + a.equipmentCorrectionIls) * 100)).toBe(Math.round(result!.totalMoneyLossIls * 100));
      expect(result!.totalMoneyLossIls).toBeGreaterThanOrEqual(0);
    }
  });

  it("does not report an equipment part without telemetry", () => {
    expect(new LossEngine().calculateLoss({ ...base, mode: "estimated" })?.attribution).toEqual({ available: false, reason: "no_telemetry" });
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
