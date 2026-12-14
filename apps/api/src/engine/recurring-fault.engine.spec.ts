import { detectRecurringFaults, type FaultReport, type LossDay } from "./recurring-fault.engine";

/** n days from 2026-06-01, clear unless `cloudy` says so; actual = level x baseline (with a fixed site offset). */
function series(n: number, level: (i: number) => number, cloudy: (i: number) => boolean = () => false): LossDay[] {
  const start = Date.parse("2026-06-01T00:00:00Z");
  return Array.from({ length: n }, (_, i) => ({
    date: new Date(start + i * 86_400_000).toISOString().slice(0, 10),
    baselineKwh: 40,
    actualKwh: 40 * 1.08 * level(i),
    cloudCoverPercent: cloudy(i) ? 80 : 10
  }));
}

const evaluated = (report: FaultReport) => {
  if (report.status !== "evaluated") throw new Error(`not evaluated: ${JSON.stringify(report)}`);
  return report;
};
const kinds = (days: LossDay[]) => evaluated(detectRecurringFaults(days)).findings.map((f) => f.kind);

// Small deterministic wobble so medians and slopes see realistic data.
const wobble = (i: number) => 1 + 0.03 * Math.sin(i * 1.7);

describe("detectRecurringFaults", () => {
  it("needs enough clear days before the recent window", () => {
    expect(detectRecurringFaults([])).toEqual({ status: "insufficient_history", clearDays: 0 });
    expect(detectRecurringFaults(series(20, wobble))).toMatchObject({ status: "insufficient_history" });
    expect(detectRecurringFaults(series(60, wobble, () => true))).toEqual({ status: "insufficient_history", clearDays: 0 });
  });

  it("calibrates to the site's own level and reports nothing for a healthy system", () => {
    const report = evaluated(detectRecurringFaults(series(60, wobble)));
    expect(report.calibration).toBeCloseTo(1.08, 1);
    expect(report.findings).toEqual([]);
  });

  it("finds a persistent drop of 15 %", () => {
    const report = evaluated(detectRecurringFaults(series(60, (i) => wobble(i) * (i >= 50 ? 0.85 : 1))));
    expect(report.findings).toContainEqual(
      expect.objectContaining({ kind: "persistent_underperformance", lossShare: expect.closeTo(0.15, 1) })
    );
  });

  it("ignores cloudy days, where the weather data is least reliable", () => {
    // Every cloudy day reads 40 % low; clear days are healthy.
    const days = series(60, (i) => wobble(i) * (i % 3 === 0 ? 0.6 : 1), (i) => i % 3 === 0);
    expect(kinds(days)).toEqual([]);
  });

  it("finds repeated clear-day outages but not a single one", () => {
    const once = series(60, (i) => (i === 55 ? 0.1 : wobble(i)));
    expect(kinds(once)).toEqual([]);
    const twice = series(60, (i) => (i === 50 || i === 56 ? 0.1 : wobble(i)));
    expect(kinds(twice)).toEqual(["repeated_outages"]);
  });

  it("does not let outage days lower the site's calibration", () => {
    const days = series(60, (i) => (i % 9 === 0 && i < 40 ? 0.05 : wobble(i)));
    expect(evaluated(detectRecurringFaults(days)).calibration).toBeCloseTo(1.08, 1);
  });

  it("finds a gradual decline such as soiling", () => {
    // Loses 12 % over the last 30 days.
    const days = series(90, (i) => wobble(i) * (i >= 60 ? 1 - (0.12 * (i - 59)) / 30 : 1));
    expect(kinds(days)).toContain("gradual_decline");
  });

  it("does not call a slope a decline while the site is still at its normal level", () => {
    // Rose 6 % above normal, then drifted back down to it.
    const days = series(90, (i) => (i >= 60 ? 1.06 - (0.06 * (i - 59)) / 30 : 1));
    expect(kinds(days)).toEqual([]);
  });

  it("drops unusable days and does not depend on input order", () => {
    const days = series(60, (i) => wobble(i) * (i >= 50 ? 0.85 : 1));
    const noisy = [
      ...days.reverse(),
      { date: "bad", actualKwh: 1, baselineKwh: 1, cloudCoverPercent: 0 },
      { date: "2026-06-03", actualKwh: Number.NaN, baselineKwh: 40, cloudCoverPercent: 0 },
      { date: "2026-06-04", actualKwh: 10, baselineKwh: 0, cloudCoverPercent: 0 }
    ];
    expect(detectRecurringFaults(noisy)).toEqual(detectRecurringFaults(days));
  });
});
