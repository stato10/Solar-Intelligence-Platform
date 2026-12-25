import { assessProduction, NO_REFERENCE, type ProductionAssessment } from "./production-alert.engine";
import type { LossDay } from "./recurring-fault.engine";

const date = (i: number) => new Date(Date.UTC(2026, 6, 1 + i)).toISOString().slice(0, 10);

/** Days with a 50 kWh baseline; `level(i)` is actual/baseline, `cloud(i)` the cloud cover. */
function series(count: number, level: (i: number) => number, cloud: (i: number) => number = () => 10): LossDay[] {
  return Array.from({ length: count }, (_, i) => ({
    date: date(i),
    baselineKwh: 50,
    actualKwh: 50 * level(i),
    cloudCoverPercent: cloud(i)
  }));
}

function dropOf(result: ProductionAssessment) {
  if (result.status !== "drop") throw new Error(`Expected a drop, got ${result.status}`);
  return result;
}

describe("assessProduction", () => {
  it("reports the second bad clear day in a row with their average figures", () => {
    // The brief's example: 48.2 expected, 39.4 produced (18.3 % less).
    const days = series(30, () => 1);
    days[28] = { ...days[28], baselineKwh: 48.2, actualKwh: 39.4 };
    days[29] = { ...days[29], baselineKwh: 48.2, actualKwh: 39.4 };
    const { drop, referenceLevel } = dropOf(assessProduction(days));
    expect(drop).toEqual({
      kind: "single_day_drop", since: date(28), lastDate: date(29),
      expectedKwh: 48.2, actualKwh: 39.4, evidenceDays: 2, affectedDaysPerMonth: 30
    });
    expect(referenceLevel).toBe(1);
  });

  it("does not alert on one bad clear day, however large, nor on two with a normal one between", () => {
    for (const level of [0.8, 0.4, 0]) {
      expect(assessProduction(series(30, (i) => (i === 29 ? level : 1))).status).toBe("checking");
      expect(assessProduction(series(5, (i) => (i === 4 ? level : 1))).status).not.toBe("drop");
      // Clouds after it do not turn it into "all is fine".
      const cloudyAfter = series(40, (i) => (i >= 29 ? level : 1), (i) => (i > 29 ? 80 : 10));
      expect(assessProduction(cloudyAfter).status).toBe("checking");
    }
    expect(assessProduction(series(30, (i) => (i === 27 || i === 29 ? 0.8 : 1))).status).toBe("checking");
  });

  it("skips cloudy days between the two, but not a gap of weeks", () => {
    const low = (first: number) => (i: number) => (i === first || i === 39 ? 0.8 : 1);
    const cloudyBetween = (first: number) => (i: number) => (i > first && i < 39 ? 80 : 10);
    expect(dropOf(assessProduction(series(40, low(34), cloudyBetween(34)))).drop).toMatchObject({ since: date(34), evidenceDays: 2 });
    expect(assessProduction(series(40, low(24), cloudyBetween(24))).status).toBe("checking");
  });

  it("does not alert on a healthy site, normal noise, or no data", () => {
    expect(assessProduction(series(40, () => 1)).status).toBe("normal");
    expect(assessProduction(series(40, (i) => (i >= 38 ? 0.88 : 1))).status).toBe("normal");
    expect(assessProduction([]).status).toBe("learning");
  });

  it("measures against the site's own level, not the model", () => {
    // A system that always makes 90 % of the model is healthy at 90 %...
    expect(assessProduction(series(40, () => 0.9)).status).toBe("normal");
    // ...and its expected production is 45, not 50.
    const { drop } = dropOf(assessProduction(series(40, (i) => (i >= 38 ? 0.72 : 0.9))));
    expect(drop).toMatchObject({ expectedKwh: 45, actualKwh: 36 });
  });

  it("needs a larger drop while the site's own level is unknown", () => {
    expect(assessProduction(series(6, (i) => (i >= 4 ? 0.82 : 1))).status).toBe("normal");
    const result = dropOf(assessProduction(series(6, (i) => (i >= 4 ? 0.78 : 1))));
    expect(result.drop.kind).toBe("single_day_drop");
    expect(result.referenceLevel).toBe(1);
    // A few earlier days already show that this site runs at 85 % of the model.
    expect(dropOf(assessProduction(series(6, (i) => (i >= 4 ? 0.6 : 0.85)))).referenceLevel).toBe(0.85);
  });

  it("does not judge a new site against the model alone", () => {
    expect(assessProduction(series(4, (i) => (i >= 2 ? 0.6 : 1))).status).toBe("learning");
    // A real system with a wrong size on file made a quarter of the model all year.
    for (const count of [2, 5, 10, 20]) expect(assessProduction(series(count, () => 0.25)).status).toBe("learning");
    expect(assessProduction(series(60, () => 0.25)).status).toBe("normal");
  });

  it("reports a new site that produces nothing, and closes when it runs, at any level", () => {
    const { drop, referenceLevel } = dropOf(assessProduction(series(5, () => 0)));
    expect(drop).toMatchObject({ kind: "single_day_drop", actualKwh: 0, expectedKwh: 50, evidenceDays: 2 });
    expect(referenceLevel).toBe(NO_REFERENCE);
    const repaired = (i: number) => (i >= 5 ? 0.7 : 0);
    expect(assessProduction(series(6, repaired), { reference: referenceLevel }).status).toBe("learning");
    expect(assessProduction(series(60, repaired), { reference: referenceLevel }).status).toBe("normal");
  });

  it("keeps a new site's alert through clouds while it is off, and opens none once it runs", () => {
    const cloudyFrom = (day: number) => (i: number) => (i >= day ? 80 : 10);
    expect(assessProduction(series(19, () => 0, cloudyFrom(5)), { reference: NO_REFERENCE }).status).toBe("unknown");
    expect(assessProduction(series(14, (i) => (i >= 3 ? 1 : 0), cloudyFrom(3))).status).toBe("learning");
  });

  it("does not close a lasting drop on a low day after clouds", () => {
    const level = (i: number) => (i < 30 ? 1 : i === 45 ? 0.86 : 0.8);
    const cloud = (i: number) => (i >= 33 && i < 45 ? 80 : 10);
    expect(assessProduction(series(47, level, cloud), { reference: 1 }).status).not.toBe("normal");
  });

  it("keeps an early warning open through clouds until a normal clear day", () => {
    const level = (i: number) => (i === 30 || i === 40 ? 0.8 : 1);
    const cloud = (i: number) => (i > 30 && i !== 40 && i !== 46 ? 80 : 10);
    const at = (count: number) => assessProduction(series(count, level, cloud), { reference: 1 }).status;
    expect([at(41), at(44), at(45), at(46), at(47)]).toEqual(["drop", "drop", "checking", "checking", "normal"]);
  });

  it("never judges a cloudy day, and says unknown after a long cloudy spell", () => {
    const cloudyLast = (from: number) => (i: number) => (i >= from ? 80 : 10);
    expect(assessProduction(series(30, (i) => (i === 29 ? 0.5 : 1), cloudyLast(29))).status).toBe("normal");
    expect(assessProduction(series(40, () => 1, cloudyLast(30))).status).toBe("unknown");
  });

  it("turns a lasting drop into a persistent alert that starts at the first low day", () => {
    const { drop } = dropOf(assessProduction(series(40, (i) => (i >= 32 ? 0.8 : 1))));
    expect(drop).toMatchObject({
      kind: "persistent_underperformance", since: date(32), lastDate: date(39),
      expectedKwh: 50, actualKwh: 40, evidenceDays: 8, affectedDaysPerMonth: 30
    });
  });

  it("keeps a long fault open against the stored reference level", () => {
    const longFault = series(100, () => 0.8);
    expect(assessProduction(longFault).status).toBe("normal"); // absorbed into the calibration
    expect(dropOf(assessProduction(longFault, { reference: 1 })).drop).toMatchObject({ expectedKwh: 50, actualKwh: 40 });
  });

  it("closes a persistent drop after two healthy clear days", () => {
    const fixedAt = (day: number) => series(40, (i) => (i >= 30 && i < day ? 0.8 : 1));
    expect(assessProduction(fixedAt(39)).status).toBe("drop");
    expect(assessProduction(fixedAt(38)).status).toBe("normal");
  });

  it("projects outages over the outage days, not the whole month, and waits longer to close", () => {
    const outages = new Set([25, 30, 36]);
    const { drop } = dropOf(assessProduction(series(40, (i) => (outages.has(i) ? 0.1 : 1))));
    expect(drop).toMatchObject({ kind: "repeated_outages", evidenceDays: 3, affectedDaysPerMonth: 3, expectedKwh: 50, actualKwh: 5 });
    expect(assessProduction(series(42, (i) => (outages.has(i) ? 0.1 : 1))).status).toBe("normal");
  });

  it("projects a full month while the system is still down", () => {
    const { drop } = dropOf(assessProduction(series(40, (i) => (i >= 37 ? 0 : 1))));
    expect(drop).toMatchObject({ kind: "repeated_outages", evidenceDays: 3, affectedDaysPerMonth: 30, actualKwh: 0 });
  });

  it("moves on from an old outage to the drop that is happening now", () => {
    const level = (i: number) => (i >= 28 && i < 30 ? 0 : i >= 30 ? 0.8 : 1);
    expect(dropOf(assessProduction(series(40, level))).drop).toMatchObject({
      kind: "persistent_underperformance", actualKwh: 40, affectedDaysPerMonth: 30
    });
  });

  it("keeps an alert from the first weeks open while the fault lasts", () => {
    const level = (i: number) => (i >= 4 ? 0.75 : 1);
    const opened = dropOf(assessProduction(series(6, level)));
    for (const count of [12, 30, 60, 100]) {
      expect(assessProduction(series(count, level), { reference: opened.referenceLevel }).status).toBe("drop");
    }
  });

  describe("with last year's days", () => {
    const N = 480;
    const dirt = (i: number) => (i < N - 30 ? 1 : 1 - 0.004 * (i - N + 31));

    it("shows a gradual decline with its current figures", () => {
      const { drop } = dropOf(assessProduction(series(N, dirt)));
      expect(drop.kind).toBe("gradual_decline");
      expect(drop.evidenceDays).toBe(5);
      expect(drop.actualKwh).toBeLessThan(46);
    });

    it("expects less in the season that is always weaker, in every kind of alert", () => {
      const winter = (i: number) => (i % 365 >= 90 ? 0.85 : 1);
      expect(assessProduction(series(N, winter)).status).toBe("normal");
      const { drop } = dropOf(assessProduction(series(N, (i) => winter(i) * (i >= N - 2 ? 0.8 : 1))));
      expect(drop).toMatchObject({ kind: "single_day_drop", expectedKwh: 42.5, actualKwh: 34 });
    });

    it("judges an open alert by the season since the day it opened", () => {
      // Opened on day 440, before the weak season that starts on day 455.
      const level = (i: number) => (i % 365 >= 90 ? 0.85 : 1);
      const open = { reference: 1, referenceDate: date(440), openKind: "persistent_underperformance" as const };
      expect(assessProduction(series(N, level), open).status).toBe("normal");
    });

    it("does not take a fault that lasts over a year for the season", () => {
      const open = { reference: 1, referenceDate: date(490), openKind: "persistent_underperformance" as const };
      for (const count of [800, 850, 950]) {
        const days = series(count, (i) => (i >= 480 ? 0.85 : 1)).slice(21);
        expect(assessProduction(days, open).status).toBe("drop");
      }
    });

    it("does not count the season twice when the normal level comes from a few recent days", () => {
      // The logger was away for months; the site makes 0.8 at this time every year.
      const days = series(N, (i) => (i % 365 >= 90 ? (i >= N - 2 ? 0.6 : 0.8) : 1)).filter((_, i) => i < 200 || i >= N - 6);
      const { drop, referenceLevel } = dropOf(assessProduction(days));
      expect(drop).toMatchObject({ kind: "single_day_drop", expectedKwh: 40, actualKwh: 30 });
      const open = { reference: referenceLevel, referenceDate: date(N - 1), openKind: drop.kind };
      expect(assessProduction(days, open).status).toBe("drop");
    });

    it("keeps an open drop between the opening and the closing limit, and shows a new sharp drop", () => {
      const open = { reference: 1, referenceDate: date(N - 25), openKind: "persistent_underperformance" as const };
      const partly = (i: number) => (i < N - 30 ? 1 : 0.92);
      expect(dropOf(assessProduction(series(N, partly), open)).drop).toMatchObject({ kind: "persistent_underperformance", actualKwh: 46 });
      expect(assessProduction(series(N, (i) => (i >= N - 2 ? 1 : partly(i))), open).status).toBe("normal");
      const { drop } = dropOf(assessProduction(series(N, (i) => (i >= N - 2 ? 0.6 : partly(i))), open));
      // The kind stays, so the alert is still held when the sharp part is over.
      expect(drop).toMatchObject({ kind: "persistent_underperformance", evidenceDays: 2, actualKwh: 30 });
    });

    it("keeps an alert from a rough level open after the missing days are filled in", () => {
      const open = { reference: 0.8, referenceDate: date(N - 1), openKind: "single_day_drop" as const };
      const days = series(N, (i) => (i >= N - 2 ? 0.6 : i % 365 >= 90 ? 0.8 : 1));
      expect(assessProduction(days, open).status).toBe("drop");
    });

    it("does not hold a decline in weeks that were not measured last year", () => {
      const open = { reference: 1, referenceDate: date(N - 15), openKind: "gradual_decline" as const };
      const days = series(N, (i) => (i >= N - 20 ? 0.96 : 1)).filter((_, i) => i < 85 || i > 140);
      expect(assessProduction(days, open).status).toBe("normal");
    });

    it("keeps an open decline until the level is really back", () => {
      const open = { reference: 1, referenceDate: date(N - 15), openKind: "gradual_decline" as const };
      const at = (level: number) => assessProduction(series(N, (i) => (i >= N - 20 ? level : 1)), open).status;
      expect([at(0.94), at(0.96), at(0.98)]).toEqual(["drop", "drop", "normal"]);
    });
  });

  it("does not hold a repaired fault open in the first year, when the rest may be the season", () => {
    const repaired = series(100, (i) => (i < 40 ? 1 : i < 60 ? 0.8 : 0.93));
    expect(assessProduction(repaired, { reference: 1, openKind: "persistent_underperformance" }).status).toBe("normal");
  });
});
