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

  describe("with the season a year earlier", () => {
    const N = 480;
    const dayOfYear = (i: number) => (i >= 365 ? i - 365 : i);
    /** Healthy, but every year loses `share` over the days 85 to 114 (low sun behind a tree). */
    const season = (share: number) => (i: number) => {
      const n = dayOfYear(i);
      return n < 85 ? 1 : 1 - (share * Math.min(30, n - 84)) / 30;
    };
    const dirt = (i: number) => (i >= N - 30 ? 1 - (0.12 * (i - N + 31)) / 30 : 1);

    it("finds a gradual decline such as soiling", () => {
      expect(kinds(series(N, (i) => wobble(i) * dirt(i)))).toEqual(["gradual_decline"]);
    });

    it("does not report a drop that comes back every year", () => {
      const days = series(N, (i) => wobble(i) * season(0.18)(i));
      // The same days without last year look like a fault.
      expect(kinds(days.slice(-104))).toEqual(["persistent_underperformance"]);
      expect(kinds(days)).toEqual([]);
    });

    it("still finds dirt that comes on top of the season", () => {
      expect(kinds(series(N, (i) => wobble(i) * season(0.1)(i) * dirt(i)))).toContain("gradual_decline");
    });

    it("lets last year explain a fifth at most, so an old fault does not hide a new one", () => {
      const days = series(N, (i) => wobble(i) * (dayOfYear(i) >= 100 ? 0.65 : 1));
      expect(kinds(days)).toEqual(["persistent_underperformance"]);
    });

    it("does not call a drop a decline when the same weeks last year were not measured", () => {
      const days = series(N, (i) => wobble(i) * dirt(i)).filter((_, i) => i < 75 || i > 140);
      expect(kinds(days)).toEqual([]);
    });

    it("never turns a better season last year into a drop now", () => {
      expect(kinds(series(N, (i) => wobble(i) * (i >= 85 && i < 200 ? 1.2 : 1)))).toEqual([]);
    });
  });

  it("does not call a slow drop a decline without last year's days, until it is a persistent drop", () => {
    const days = series(90, (i) => wobble(i) * (i >= 60 ? 1 - (0.12 * (i - 59)) / 30 : 1));
    expect(kinds(days)).toEqual([]);
    const deeper = series(90, (i) => wobble(i) * (i >= 60 ? 1 - (0.2 * (i - 59)) / 30 : 1));
    expect(kinds(deeper)).toEqual(["persistent_underperformance"]);
  });

  it("does not call a slope a decline while the site is still at its normal level", () => {
    // Rose 6 % above normal, then drifted back down to it.
    const days = series(90, (i) => (i >= 60 ? 1.06 - (0.06 * (i - 59)) / 30 : 1));
    expect(kinds(days)).toEqual([]);
  });

  it("drops unusable days and does not depend on input order", () => {
    const days = series(60, (i) => wobble(i) * (i >= 50 ? 0.85 : 1));
    const noisy = [
      ...[...days].reverse(),
      { ...days[10] }, // re-sent day
      { date: "bad", actualKwh: 1, baselineKwh: 1, cloudCoverPercent: 0 },
      { date: "2026-13-01", actualKwh: 1, baselineKwh: 1, cloudCoverPercent: 0 },
      { date: "2026-02-30", actualKwh: 1, baselineKwh: 1, cloudCoverPercent: 0 },
      { date: "2026-06-03", actualKwh: Number.NaN, baselineKwh: 40, cloudCoverPercent: 0 },
      { date: "2026-06-04", actualKwh: 10, baselineKwh: 0, cloudCoverPercent: 0 }
    ];
    expect(detectRecurringFaults(noisy)).toEqual(detectRecurringFaults(days));
  });

  it("counts a re-sent outage day once", () => {
    const days = series(60, (i) => (i === 55 ? 0.1 : wobble(i)));
    expect(kinds([...days, { ...days[55] }])).toEqual([]);
  });

  it("reports a site that produced nothing as outages, not as healthy", () => {
    const report = evaluated(detectRecurringFaults(series(60, () => 0)));
    expect(report.calibration).toBe(1);
    expect(report.findings.map((f) => f.kind)).toContain("repeated_outages");
  });

  it("calls a sudden drop persistent underperformance, not a gradual decline", () => {
    // 15 % step in the middle of the last 30 days.
    const days = series(90, (i) => wobble(i) * (i >= 75 ? 0.85 : 1));
    expect(kinds(days)).toEqual(["persistent_underperformance"]);
  });

  it("keeps reporting a long fault when the caller passes the earlier reference", () => {
    // Drop on day 40; by day 140 the trailing window is all faulty.
    const days = series(140, (i) => wobble(i) * (i >= 40 ? 0.85 : 1));
    expect(kinds(days)).toEqual([]);
    const withReference = evaluated(detectRecurringFaults(days, { reference: 1.08 }));
    expect(withReference.findings.map((f) => f.kind)).toEqual(["persistent_underperformance"]);
    expect(withReference.calibrationDays).toBe(0);
  });
});
