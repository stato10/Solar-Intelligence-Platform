import { readFileSync } from "fs";
import { join } from "path";
import { Test } from "@nestjs/testing";
import { IntelligenceEvaluatorService } from "./intelligence-evaluator.service";
import { IntelligenceModule } from "./intelligence.module";
import type { IntelligenceInput } from "./intelligence.types";
import type { LossBreakdown } from "../engine/loss.engine";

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

  it("estimates the same typical-day loss at noon, under clouds and at night (ADR-0019)", () => {
    const site = {
      ...base,
      benchmark: { ...base.benchmark, expectedProductionKwh: 36.1 },
      soiling: { ...base.soiling, basis: "cleaning_date" as const, estimatedLossPercent: 4 },
      heat: { ...base.heat, estimatedLossPercent: 6 },
      engineTariff: { importRate: 0.6, exportRate: 0.2, selfUsePercent: 50 }
    };
    const at = (ghi: number, cloudCover: number) => loss({ ...site, engineContext: { ghi, cloudCover, temperature: 20, pm10: 45, daysWithoutRain: 5 } });
    const noon = at(900, 0);
    // 10 % of 36.1 kWh; half valued at 0.60 and half at 0.20.
    expect(noon.totalLossKwh).toBeCloseTo(3.61, 3);
    expect(noon.totalMoneyLossIls).toBeCloseTo(1.44, 2);
    expect(noon.causes).toMatchObject({ clouds: 0 });
    expect(noon.causes.dust).toBeCloseTo(3.61 * 0.4, 3);
    expect(at(500, 50)).toEqual(noon);
    expect(at(0, 0)).toEqual(noon);
  });

  it("names no dirt loss without a cleaning date, estimated or measured (X46)", () => {
    const context = { cloudCover: 20, temperature: 30, pm10: 60, daysWithoutRain: 20 };
    const withBasis = (basis: "cleaning_date" | "unknown") => ({
      ...base,
      heat: { ...base.heat, estimatedLossPercent: 6 },
      soiling: { ...base.soiling, basis, estimatedLossPercent: basis === "unknown" ? 0 : 4 },
      engineContext: context
    });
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
});
