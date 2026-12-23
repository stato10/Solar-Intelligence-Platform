import { readFileSync } from "fs";
import { join } from "path";
import { Test } from "@nestjs/testing";
import { IntelligenceEvaluatorService } from "./intelligence-evaluator.service";
import { IntelligenceModule } from "./intelligence.module";
import type { IntelligenceInput } from "./intelligence.types";
import type { LossBreakdown } from "../engine/loss.engine";
import { FinancialEngine } from "../engine/financial.engine";

function camelize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(camelize);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, v]) => [key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()), camelize(v)])
    );
  }
  return value;
}

const fixture = join(__dirname, "../../../engine/tests/fixtures/engine/v1/expected-baseline.json");

describe("IntelligenceEvaluatorService with a measured day (ADR-0011)", () => {
  let evaluator: IntelligenceEvaluatorService;
  let base: IntelligenceInput;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [IntelligenceModule] }).compile();
    evaluator = moduleRef.get(IntelligenceEvaluatorService);
    // The engine golden output is snake_case; the API's engine client maps it to camelCase.
    const engine = camelize(JSON.parse(readFileSync(fixture, "utf8"))) as Omit<IntelligenceInput, "siteId" | "generatedAt">;
    base = { ...engine, siteId: "site-1", generatedAt: "2026-12-14T08:00:00Z" };
  });

  const loss = (input: IntelligenceInput) => evaluator.evaluate(input).lossBreakdown as LossBreakdown;

  it("without a measured day the split stays unavailable (current snapshot only)", () => {
    const result = loss({
      ...base,
      engineContext: { cloudCover: 20, temperature: 25, weather: { source: "observed", basis: "current_snapshot" } }
    });
    expect(result.mode).toBe("estimated");
    expect(result.attribution).toEqual({ available: false, reason: "no_telemetry" });
    // A typical day, not a measured one.
    expect(result.periodDate).toBeUndefined();
  });

  it("names CAMS as the irradiance source so the card can credit Copernicus (ADR-0013)", () => {
    const expected = base.benchmark.expectedProductionKwh;
    const result = loss({
      ...base,
      engineContext: {
        cloudCover: 0,
        temperature: 25,
        lossPeriod: {
          date: "2026-12-13",
          actualKwh: expected * 0.6,
          weather: {
            cloudCoverPercent: 10,
            maxTemperatureC: 22,
            daylightHours: 10,
            effectiveIrradiationKwhM2: 3,
            irradianceSource: "cams"
          },
          weatherAdjustedKwh: expected * 0.7
        }
      }
    });
    expect(result.irradianceSource).toBe("cams");
  });

  it("uses yesterday's measured production and weather and reports the split", () => {
    const expected = base.benchmark.expectedProductionKwh;
    const result = loss({
      ...base,
      engineContext: {
        cloudCover: 0,
        temperature: 25,
        weather: { source: "observed", basis: "current_snapshot" },
        lossPeriod: {
          date: "2026-12-13",
          actualKwh: expected * 0.5,
          weather: { cloudCoverPercent: 10, maxTemperatureC: 22, daylightHours: 10, effectiveIrradiationKwhM2: 3 },
          weatherAdjustedKwh: expected * 0.7
        }
      }
    });
    expect(result.mode).toBe("real");
    expect(result.periodDate).toBe("2026-12-13");
    expect(result.irradianceSource).toBe("open_meteo");
    expect(result.attribution).toMatchObject({ available: true, weatherBasis: "period" });
    if (!result.attribution.available) throw new Error("expected a split");
    // The measured day's baseline (70 % of typical) explains 30 points of the 50 % gap.
    expect(result.attribution.weatherAdjustedExpectedKwh).toBeCloseTo(expected * 0.7, 2);
    expect(result.attribution.weatherErrorKwh).toBeCloseTo(expected * 0.3, 2);
    expect(result.attribution.equipmentCorrectionKwh).toBeCloseTo(expected * 0.2, 2);
    expect(result.attribution.weatherErrorKwh + result.attribution.equipmentCorrectionKwh).toBeCloseTo(result.attribution.gapKwh, 9);
  });

  it("blames yesterday's weather, not today's, for yesterday's gap", () => {
    const expected = base.benchmark.expectedProductionKwh;
    const result = loss({
      ...base,
      // Today is overcast; yesterday was clear.
      engineContext: {
        cloudCover: 90,
        temperature: 25,
        lossPeriod: {
          date: "2026-12-13",
          actualKwh: expected * 0.8,
          weather: { cloudCoverPercent: 0, maxTemperatureC: 20, daylightHours: 10, effectiveIrradiationKwhM2: 5 },
          weatherAdjustedKwh: expected
        }
      }
    });
    expect(result.causes.clouds).toBe(0);
    expect(result.attribution).toMatchObject({ available: true, weatherErrorKwh: 0 });
  });

  it("simulates cleaning with the monthly leakage, not one day's loss (X23)", () => {
    const expected = base.benchmark.expectedProductionKwh;
    const result = evaluator.evaluate({
      ...base,
      engineContext: {
        cloudCover: 0,
        temperature: 25,
        lossPeriod: {
          date: "2026-12-13",
          actualKwh: expected * 0.5,
          weather: { cloudCoverPercent: 10, maxTemperatureC: 22, daylightHours: 10, effectiveIrradiationKwhM2: 3 },
          weatherAdjustedKwh: expected * 0.7
        }
      }
    });
    const battery = new FinancialEngine().simulate(
      result.profit.currentMonthlyIls,
      0,
      result.profit.headroomMonthlyIls * 12,
      { cleaning: false, battery: true, automation: false }
    );
    expect(result.simulations).toEqual(battery);
    const dayLoss = (result.lossBreakdown as LossBreakdown).totalMoneyLossIls;
    expect(dayLoss).not.toBeCloseTo(result.profit.maintenanceLeakageMonthlyIls, 2);
  });

  it("names no dirt loss without a cleaning date, estimated or measured (X46)", () => {
    const context = { cloudCover: 20, temperature: 30, pm10: 60, daysWithoutRain: 20 };
    const withBasis = (basis: "cleaning_date" | "unknown") => ({ ...base, soiling: { ...base.soiling, basis }, engineContext: context });
    const undated = loss(withBasis("unknown"));
    expect(undated.causes.dust).toBe(0);
    expect(undated.causes.clouds! + undated.causes.temperature!).toBeCloseTo(undated.totalLossKwh, 2);
    const dated = loss(withBasis("cleaning_date"));
    expect(dated.causes.dust).toBeGreaterThan(0);
    expect(dated.totalLossKwh).toBeGreaterThan(undated.totalLossKwh);

    const expected = base.benchmark.expectedProductionKwh;
    const measured = loss({
      ...withBasis("unknown"),
      engineContext: {
        ...context,
        lossPeriod: {
          date: "2026-12-13",
          actualKwh: expected * 0.5,
          weather: { cloudCoverPercent: 10, maxTemperatureC: 22, daylightHours: 10, effectiveIrradiationKwhM2: 3 },
          weatherAdjustedKwh: expected * 0.7
        }
      }
    });
    expect(measured.causes.dust).toBeUndefined();
    expect(measured.causes.equipment).toBeCloseTo(expected * 0.2, 2);
  });

  it("credits cleaning with dirt's share of the leakage only, and with nothing when dirt is not estimated (X46)", () => {
    const heat = { ...base.heat, estimatedLossPercent: 6 };
    const simulate = (basis: "cleaning_date" | "unknown", estimatedLossPercent: number) => {
      const { simulations, profit } = evaluator.evaluate({ ...base, heat, soiling: { ...base.soiling, basis, estimatedLossPercent } });
      return { ...simulations!, leakage: profit.maintenanceLeakageMonthlyIls, battery: (profit.headroomMonthlyIls * 12 * 0.3) / 12 };
    };
    const undated = simulate("unknown", 0);
    expect(undated.actions).not.toContain("Cleaned Panels");
    expect(undated.deltaMonthlyIls).toBe(Math.round(undated.battery));
    const dirty = simulate("cleaning_date", 4);
    expect(dirty.actions).toContain("Cleaned Panels");
    expect(Math.abs(dirty.deltaMonthlyIls - (dirty.leakage * 0.4 + dirty.battery))).toBeLessThan(1);
  });
});
