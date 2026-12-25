import { Inject, Injectable, Logger } from "@nestjs/common";
import { SOLAR_PROVIDER_TOKEN } from "../integrations/providers/common/provider.tokens";
import { SolarForecastInput, SolarForecastOutput, SolarProvider } from "../integrations/providers/contracts/solar-provider.interface";
import { describeError } from "../common/describe-error";
import { ProviderSelectionService } from "../integrations/providers/strategy/provider-selection.service";
import { ExpectedProductionService } from "./expected-production.service";
import { FreshnessPolicyService } from "./freshness-policy.service";

/**
 * Monthly solar profile entry from PVGIS — kWh data for a specific month.
 */
export interface MonthlyProfileEntry {
  month: number;         // 1-12
  avgDailyKwh: number;   // E_d per month from PVGIS
  totalMonthlyKwh: number;
}

/**
 * Canonical solar baseline with full monthly profile.
 */
export interface CanonicalSolarBaseline {
  siteId: string;
  expectedDailyKwh: number;
  expectedWeeklyKwh: number;
  expectedMonthlyKwh: number;
  monthlyProfile: MonthlyProfileEntry[];
  yearlyEstimate: number;
  source: string;
  peakWindowStart: string;
  peakWindowEnd: string;
}

type Expectation = Pick<SolarForecastOutput, "source" | "expectedDailyKwh" | "expectedMonthlyKwh"> &
  Partial<Pick<SolarForecastOutput, "peakWindowStart" | "peakWindowEnd">>;

const isPvgis = (source: string) => /^PVGIS_V/i.test(source);

/** Calculated for the site's place and panels: not the mock or a size-based fallback. */
export function isModelledExpectation(source: unknown): boolean {
  return typeof source === "string" && /^(PVGIS_V|CAMS_)/i.test(source);
}

@Injectable()
export class SolarIngestionService {
  private readonly logger = new Logger(SolarIngestionService.name);

  constructor(
    @Inject(SOLAR_PROVIDER_TOKEN) private readonly solarProvider: SolarProvider,
    private readonly selection: ProviderSelectionService,
    private readonly expected: ExpectedProductionService,
    private readonly freshness: FreshnessPolicyService
  ) {}

  /**
   * Expected production of a typical day (ADR-0020), from the first that has it:
   * 1. PVGIS, or for an owner's site its answer of the last 30 days.
   * 2. PVGIS did not answer: its older answer for the same system.
   * 3. A typical day calculated from CAMS satellite data.
   * 4. The rough size-based estimate of the mock provider, when it is allowed.
   * Null when there is nothing; the caller decides what to do then.
   *
   * `siteBacked` means the caller checked that the site exists and who owns it.
   * Without it nothing is read, stored or requested from CAMS.
   */
  async ingestSolarBaseline(
    input: SolarForecastInput,
    options: { siteBacked?: boolean } = {}
  ): Promise<CanonicalSolarBaseline | null> {
    const useStore = options.siteBacked === true && this.usesPvgis();
    const last = useStore ? await this.expected.lastAnswer(input) : null;
    if (last && this.freshness.isFresh(last.fetchedAt, "solar_baseline")) return this.toBaseline(input.siteId, last);

    const answer = await this.askProviders(input);
    if (!useStore) return answer && this.toBaseline(input.siteId, answer);
    if (answer && isPvgis(answer.source)) {
      await this.expected.remember(input, answer);
      return this.toBaseline(input.siteId, answer);
    }
    const standIn = last ?? (await this.expected.fromCams(input)) ?? answer;
    return standIn && this.toBaseline(input.siteId, standIn);
  }

  /** Whether a rough estimate from this source can now be replaced by the CAMS one. */
  async canImprove(source: unknown, at: { latitude: number; longitude: number }): Promise<boolean> {
    return !isModelledExpectation(source) && this.usesPvgis() && (await this.expected.hasClimate(at));
  }

  /** SOLAR_PROVIDER_MODE=mock asks for made-up data, so nothing real may replace it. */
  private usesPvgis(): boolean {
    return this.selection.getSolarProviderChain().includes("pvgis");
  }

  private async askProviders(input: SolarForecastInput): Promise<SolarForecastOutput | null> {
    try {
      return await this.solarProvider.getForecast(input);
    } catch (error) {
      this.logger.error(`Solar baseline ingestion failed for site ${input.siteId}: ${describeError(error)}`);
      return null;
    }
  }

  private toBaseline(siteId: string, answer: Expectation): CanonicalSolarBaseline {
    return {
      siteId,
      expectedDailyKwh: answer.expectedDailyKwh,
      expectedWeeklyKwh: Number((answer.expectedDailyKwh * 7).toFixed(2)),
      expectedMonthlyKwh: answer.expectedMonthlyKwh,
      monthlyProfile: this.buildMonthlyProfile(answer.expectedDailyKwh, answer.expectedMonthlyKwh),
      yearlyEstimate: answer.expectedMonthlyKwh * 12,
      source: answer.source || "pvgis",
      peakWindowStart: answer.peakWindowStart || "10:00",
      peakWindowEnd: answer.peakWindowEnd || "15:00"
    };
  }

  /**
   * When PVGIS monthly breakdown isn't available, we create an approximate
   * 12-month profile using seasonal variation curves for typical locations.
   *
   * This is based on standard solar irradiance seasonal variation:
   * Summer months produce ~30-40% more than winter months in mid-latitudes.
   */
  private buildMonthlyProfile(avgDailyKwh: number, _avgMonthlyKwh: number): MonthlyProfileEntry[] {
    // Seasonal multipliers for mid-latitude locations (approx 25-40° lat)
    // These represent relative production compared to annual average
    const seasonalMultipliers = [
      0.65,  // Jan
      0.75,  // Feb
      0.95,  // Mar
      1.10,  // Apr
      1.25,  // May
      1.30,  // Jun
      1.30,  // Jul
      1.20,  // Aug
      1.05,  // Sep
      0.85,  // Oct
      0.70,  // Nov
      0.60   // Dec
    ];

    // Normalize multipliers so they average to 1.0
    const sum = seasonalMultipliers.reduce((a, b) => a + b, 0);
    const normFactor = 12 / sum;

    return seasonalMultipliers.map((multiplier, index) => {
      const normalizedMultiplier = multiplier * normFactor;
      const monthDays = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][index];
      const monthAvgDaily = avgDailyKwh * normalizedMultiplier;

      return {
        month: index + 1,
        avgDailyKwh: Number(monthAvgDaily.toFixed(2)),
        totalMonthlyKwh: Number((monthAvgDaily * monthDays).toFixed(2))
      };
    });
  }

  /**
   * Returns the expected daily kWh for a specific month from the profile.
   * Falls back to overall average if month not found.
   */
  getExpectedDailyForMonth(baseline: CanonicalSolarBaseline, month: number): number {
    const entry = baseline.monthlyProfile.find((p) => p.month === month);
    return entry?.avgDailyKwh ?? baseline.expectedDailyKwh;
  }
}
