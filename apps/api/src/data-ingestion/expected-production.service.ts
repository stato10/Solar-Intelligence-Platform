import { Injectable, Logger } from "@nestjs/common";
import { describeError } from "../common/describe-error";
import { CamsIrradianceService } from "../integrations/providers/adapters/cams-irradiance.service";
import { type AirSample, OpenMeteoAirHistoryProvider } from "../integrations/providers/adapters/open-meteo-air-history.provider";
import type { SolarForecastInput } from "../integrations/providers/contracts/solar-provider.interface";
import { PrismaService } from "../prisma/prisma.service";
import { buildClimate, climateYears, mapCell, readClimate, typicalDayKwhPerKw } from "./solar-climate";

export interface StoredExpectation {
  source: string;
  expectedDailyKwh: number;
  expectedMonthlyKwh: number;
  fetchedAt: Date;
}

/** Open-Meteo limits calls per minute, and a failure here would waste a finished CAMS job. */
const AIR_ATTEMPTS = 3;
const AIR_RETRY_MS = 61_000;

/**
 * What stands in for PVGIS when it does not answer (ADR-0020): its last answer
 * for the same system, else a typical day from CAMS. Only for sites whose owner
 * was checked, so an anonymous request can neither read nor spend anything.
 * Never throws: a database problem here must not take the dashboard down.
 */
@Injectable()
export class ExpectedProductionService {
  private readonly logger = new Logger(ExpectedProductionService.name);
  /** Seams for tests. */
  now: () => Date = () => new Date();
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms).unref());

  constructor(
    private readonly prisma: PrismaService,
    private readonly cams: CamsIrradianceService,
    private readonly airHistory: OpenMeteoAirHistoryProvider
  ) {}

  /** The last PVGIS answer, if the location and system are still the same. */
  async lastAnswer(input: SolarForecastInput): Promise<StoredExpectation | null> {
    try {
      const row = await this.prisma.siteExpectedProduction.findUnique({ where: { siteId: input.siteId } });
      return row && row.inputsKey === inputsKey(input) ? row : null;
    } catch (error) {
      this.logger.warn(`Stored expected production not readable: ${describeError(error)}`);
      return null;
    }
  }

  async remember(input: SolarForecastInput, answer: Omit<StoredExpectation, "fetchedAt">): Promise<void> {
    const row = {
      inputsKey: inputsKey(input),
      source: answer.source,
      expectedDailyKwh: answer.expectedDailyKwh,
      expectedMonthlyKwh: answer.expectedMonthlyKwh,
      fetchedAt: this.now()
    };
    try {
      await this.prisma.siteExpectedProduction.upsert({
        where: { siteId: input.siteId },
        create: { siteId: input.siteId, ...row },
        update: row
      });
    } catch (error) {
      this.logger.warn(`Expected production not stored: ${describeError(error)}`);
    }
  }

  /** Whether `fromCams` would answer now. */
  async hasClimate(at: { latitude: number; longitude: number }): Promise<boolean> {
    return (await this.climate(mapCell(at.latitude, at.longitude).key)) !== null;
  }

  /**
   * A typical day from CAMS, or null while the location is still being worked
   * out: the first call queues that in the background, for a later load.
   */
  async fromCams(input: SolarForecastInput): Promise<StoredExpectation | null> {
    const cell = mapCell(input.latitude, input.longitude);
    const climate = await this.climate(cell.key);
    if (!climate) {
      this.prepare(cell);
      return null;
    }
    const plane = { tilt: input.tilt ?? 0, azimuth: input.azimuth ?? 180 };
    const daily = typicalDayKwhPerKw(climate.slots, cell, plane) * input.systemSizeKw * (1 - input.lossPercent / 100);
    return {
      // The years are part of the credit Copernicus asks for.
      source: `CAMS_${climate.firstYear}_${climate.lastYear}`,
      expectedDailyKwh: round2(daily),
      expectedMonthlyKwh: round2((daily * 365.25) / 12),
      fetchedAt: this.now()
    };
  }

  private async climate(cell: string) {
    try {
      const row = await this.prisma.solarClimate.findUnique({ where: { cell } });
      const slots = readClimate(row?.slots);
      return row && slots ? { firstYear: row.firstYear, lastYear: row.lastYear, slots } : null;
    } catch (error) {
      this.logger.warn(`Stored solar climate not readable: ${describeError(error)}`);
      return null;
    }
  }

  private prepare(cell: { key: string; latitude: number; longitude: number }): void {
    const years = climateYears(this.now());
    const range = {
      latitude: cell.latitude,
      longitude: cell.longitude,
      first: `${years.firstYear}-01-01`,
      last: `${years.lastYear}-12-31`
    };
    this.cams.requestRange(range, async (hours) => {
      const row = { ...years, slots: buildClimate(hours, await this.airOf(range), years) };
      await this.prisma.solarClimate.upsert({ where: { cell: cell.key }, create: { cell: cell.key, ...row }, update: row });
    });
  }

  private async airOf(range: Parameters<OpenMeteoAirHistoryProvider["hours"]>[0]): Promise<Map<number, AirSample>> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.airHistory.hours(range);
      } catch (error) {
        if (attempt === AIR_ATTEMPTS) throw error;
        await this.sleep(AIR_RETRY_MS);
      }
    }
  }
}

/** Everything the expectation depends on; any change makes a stored answer invalid. */
function inputsKey(input: SolarForecastInput): string {
  return [input.latitude, input.longitude, input.systemSizeKw, input.lossPercent, input.tilt ?? "", input.azimuth ?? ""].join("|");
}

const round2 = (value: number) => Math.round(value * 100) / 100;
