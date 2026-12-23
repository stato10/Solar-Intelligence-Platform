import { attributeLoss, clampRatio, LossEngine, type LossAttribution, type LossEvaluationInput } from "./loss.engine";

const base: LossEvaluationInput = {
  mode: "real",
  expectedKwh: 40,
  actualKwh: 30,
  selfConsumptionRatio: 0.5,
  tariff: { currency: "ILS", importRate: 0.6, exportRate: 0.2 },
  factors: { radiation: 1, cloud: 0.9, temperature: 0.95, dust: 0.98, soiling: 0.96 },
  weather: { source: "observed", basis: "period" },
  weatherAdjustedExpectedKwh: 34.2
};

function split(input: LossEvaluationInput = base): LossAttribution {
  const result = attributeLoss(input, clampRatio(input.selfConsumptionRatio));
  if (!result.available) throw new Error(`unavailable: ${result.reason}`);
  return result;
}

describe("attributeLoss", () => {
  it("splits the gap into weather error and equipment correction that add up", () => {
    // 34.2 expected under the measured weather; 5.8 weather, 4.2 equipment.
    expect(split()).toEqual({
      available: true,
      method: "weather-adjusted-baseline",
      weatherBasis: "period",
      weatherAdjustedExpectedKwh: 34.2,
      gapKwh: 10,
      gapIls: 4,
      weatherErrorKwh: 5.8,
      equipmentCorrectionKwh: 4.2,
      weatherErrorIls: 2.32, // blended rate 0.4
      equipmentCorrectionIls: 1.68
    });
  });

  it("puts a cloudy day on the weather, not the panels", () => {
    const a = split({ ...base, actualKwh: 20, weatherAdjustedExpectedKwh: 20 });
    expect(a.weatherErrorKwh).toBe(20);
    expect(a.equipmentCorrectionKwh).toBe(0);
  });

  it("does not use the cloud-cover factors for the split (backtest: they leaked weather into equipment)", () => {
    const cloudy = { ...base.factors, radiation: 0, cloud: 0.02, temperature: 0.5 };
    expect(split({ ...base, factors: cloudy })).toEqual(split());
  });

  it("reports a day sunnier than the typical day as a negative weather error", () => {
    const a = split({ ...base, actualKwh: 44, weatherAdjustedExpectedKwh: 48 });
    expect(a.weatherErrorKwh).toBe(-8);
    expect(a.equipmentCorrectionKwh).toBe(4);
  });

  it("finds a planted fault on a cloudy day", () => {
    // Weather explains 40 -> 25; a string down took another 5.
    const a = split({ ...base, actualKwh: 20, weatherAdjustedExpectedKwh: 25 });
    expect(a.weatherErrorKwh).toBe(15);
    expect(a.equipmentCorrectionKwh).toBe(5);
  });

  it("reports outperformance as a negative equipment correction", () => {
    const a = split({ ...base, actualKwh: 45 });
    expect(a.weatherErrorKwh).toBe(5.8);
    expect(a.equipmentCorrectionKwh).toBe(-10.8);
    expect(a.weatherErrorIls + a.equipmentCorrectionIls).toBeCloseTo(-2, 9);
  });

  it.each([
    [{ mode: "estimated" as const }, "no_telemetry"],
    [{ weather: { source: "defaulted" as const, basis: "period" as const } }, "weather_defaulted"],
    [{ weather: undefined }, "weather_defaulted"],
    [{ weather: { source: "observed" as const, basis: "current_snapshot" as const } }, "weather_not_period_matched"],
    [{ weatherAdjustedExpectedKwh: undefined }, "weather_unknown"],
    [{ weatherAdjustedExpectedKwh: Number.NaN }, "weather_unknown"],
    [{ weatherAdjustedExpectedKwh: Number.POSITIVE_INFINITY }, "weather_unknown"],
    [{ weatherAdjustedExpectedKwh: -1 }, "weather_unknown"]
  ])("is unavailable for %j (%s)", (override, reason) => {
    expect(attributeLoss({ ...base, ...override }, 0.5)).toEqual({ available: false, reason });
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

  it("makes the kWh parts add up to the rounded gap exactly", () => {
    // Rounding each part on its own would give 26.665 + (-16.665) = 10.000;
    // the equipment part is the remainder of the rounded gap (10.001) instead.
    const a = split({ ...base, expectedKwh: 40.0004, actualKwh: 29.9996, weatherAdjustedExpectedKwh: 40.0004 * 0.33337 });
    expect(a.gapKwh).toBe(10.001);
    expect(a.weatherErrorKwh + a.equipmentCorrectionKwh).toBeCloseTo(a.gapKwh, 9);
  });

  it("keeps cause shares non-negative and finite for out-of-range or missing factors", () => {
    const causes = new LossEngine().calculateLoss({
      ...base,
      mode: "estimated",
      factors: { radiation: 1, cloud: 1.3, temperature: Number.NaN, dust: 0.9, soiling: 0.9 }
    })?.causes;
    expect(causes).toEqual({ clouds: 0, temperature: 0, dust: 10 });
  });

  it("keeps causes consistent with the split when one is available", () => {
    // Gap 10: weather 5.8, equipment 4.2. The cloud factors would have blamed clouds for most of it.
    expect(new LossEngine().calculateLoss(base)?.causes).toEqual({ clouds: 5.8, temperature: 0, equipment: expect.closeTo(4.2, 9) });
    // A sunnier-than-typical day: nothing of the loss is weather.
    const sunny = new LossEngine().calculateLoss({ ...base, actualKwh: 38, weatherAdjustedExpectedKwh: 45 });
    expect(sunny?.causes).toEqual({ clouds: 0, temperature: 0, equipment: 2 });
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

describe("loss confidence (X47)", () => {
  const levels = (input: Partial<LossEvaluationInput>) => {
    const loss = new LossEngine().calculateLoss({ ...base, ...input });
    return [loss?.confidence, loss?.causeConfidence];
  };

  it("is high only for a measured day with its own weather", () => {
    expect(levels({})).toEqual(["high", "medium"]);
  });

  it("is medium for measured production without that day's weather", () => {
    expect(levels({ weather: { source: "observed", basis: "current_snapshot" } })).toEqual(["medium", "low"]);
    expect(levels({ weather: { source: "defaulted", basis: "current_snapshot" } })).toEqual(["medium", "low"]);
  });

  it("is low for estimated production, with or without observed weather", () => {
    expect(levels({ mode: "estimated" })).toEqual(["low", "low"]);
    expect(levels({ mode: "estimated", weather: { source: "defaulted", basis: "current_snapshot" } })).toEqual(["low", "low"]);
  });
});
