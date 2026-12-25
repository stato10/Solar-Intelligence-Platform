import type { CamsHour } from "../integrations/providers/adapters/cams-irradiance";
import { ExpectedProductionService } from "./expected-production.service";
import { FreshnessPolicyService } from "./freshness-policy.service";
import { isModelledExpectation, SolarIngestionService } from "./solar-ingestion.service";

const DAY = 86_400_000;
const INPUT = { siteId: "s1", latitude: 32.0889, longitude: 34.8864, systemSizeKw: 10, lossPercent: 14, tilt: 20, azimuth: 180 };
const SITE = { siteBacked: true };
const pvgis = { source: "PVGIS_V5_3", expectedDailyKwh: 44, expectedWeeklyKwh: 308, expectedMonthlyKwh: 1338 };
const rough = { source: "PVGIS_MOCK", expectedDailyKwh: 36.12, expectedWeeklyKwh: 252.84, expectedMonthlyKwh: 1083.6 };

/** Sun all day at half strength: enough to tell a calculated figure from the rough one. */
function camsYears(range: { first: string; last: string }) {
  const hours: CamsHour[] = [];
  const air = new Map<number, { temperatureC: number; windMs: number }>();
  for (let t = Date.parse(range.first); t < Date.parse(range.last) + DAY; t += 3_600_000) {
    const up = new Date(t).getUTCHours() >= 5 && new Date(t).getUTCHours() < 15;
    const w = up ? 500 : 0;
    hours.push({ start: new Date(t), end: new Date(t + 3_600_000), toa: w, ghi: w, dhi: w, bni: 0 });
    air.set(t, { temperatureC: 20, windMs: 2 });
  }
  return { hours, air };
}

function setup(options: { chain?: string[] } = {}) {
  const expectations = new Map<string, Record<string, unknown>>();
  const climates = new Map<string, Record<string, unknown>>();
  const table = (rows: Map<string, Record<string, unknown>>, id: string) => ({
    findUnique: jest.fn(async ({ where }: { where: Record<string, string> }) => rows.get(where[id]) ?? null),
    upsert: jest.fn(async ({ where, create }: { where: Record<string, string>; create: Record<string, unknown> }) =>
      void rows.set(where[id], create))
  });
  const prisma = { siteExpectedProduction: table(expectations, "siteId"), solarClimate: table(climates, "cell") };
  let finishJob: (() => Promise<void>) | null = null;
  const requestRange = jest.fn((range: { first: string; last: string }, use: (hours: CamsHour[]) => Promise<void>) => {
    finishJob = () => use(camsYears(range).hours);
    return true;
  });
  const airHours = jest.fn(async (range: { first: string; last: string }) => camsYears(range).air);
  const expected = new ExpectedProductionService(prisma as never, { requestRange } as never, { hours: airHours } as never);
  expected.sleep = async () => undefined;
  const getForecast = jest.fn();
  const service = new SolarIngestionService(
    { getForecast } as never,
    { getSolarProviderChain: () => options.chain ?? ["pvgis", "mock"] } as never,
    expected,
    new FreshnessPolicyService()
  );
  return { service, getForecast, requestRange, expectations, climates, prisma, airHours, finishJob: () => finishJob!() };
}

describe("SolarIngestionService when PVGIS is down (ADR-0020)", () => {
  it("keeps PVGIS' answer for 30 days, and past that while PVGIS is down", async () => {
    const t = setup();
    t.getForecast.mockResolvedValueOnce(pvgis);
    expect((await t.service.ingestSolarBaseline(INPUT, SITE))?.source).toBe("PVGIS_V5_3");
    await t.service.ingestSolarBaseline(INPUT, SITE);
    expect(t.getForecast).toHaveBeenCalledTimes(1);

    t.expectations.get("s1")!.fetchedAt = new Date(Date.now() - 200 * DAY);
    t.getForecast.mockResolvedValue(rough);
    expect((await t.service.ingestSolarBaseline(INPUT, SITE))?.expectedDailyKwh).toBe(44);
    expect(t.getForecast).toHaveBeenCalledTimes(2);
    expect(t.requestRange).not.toHaveBeenCalled();
  });

  it("does not reuse the answer of another roof or size", async () => {
    const t = setup();
    t.getForecast.mockResolvedValueOnce(pvgis).mockResolvedValue(rough);
    await t.service.ingestSolarBaseline(INPUT, SITE);
    expect((await t.service.ingestSolarBaseline({ ...INPUT, tilt: 5 }, SITE))?.source).toBe("PVGIS_MOCK");
  });

  it("shows the rough figure until CAMS is ready, then one for the place and the panels", async () => {
    const t = setup();
    t.getForecast.mockResolvedValue(rough);
    expect((await t.service.ingestSolarBaseline(INPUT, SITE))?.expectedDailyKwh).toBe(36.12);
    expect(await t.service.canImprove("PVGIS_MOCK", INPUT)).toBe(false);
    await t.finishJob();
    expect(await t.service.canImprove("PVGIS_MOCK", INPUT)).toBe(true);
    expect(await t.service.canImprove("PVGIS_V5_3", INPUT)).toBe(false);

    const south = await t.service.ingestSolarBaseline(INPUT, SITE);
    expect(south?.source).toMatch(/^CAMS_\d{4}_\d{4}$/);
    const double = await t.service.ingestSolarBaseline({ ...INPUT, systemSizeKw: 20 }, SITE);
    expect(double!.expectedDailyKwh / south!.expectedDailyKwh).toBeCloseTo(2, 2);
    // Another site in the same cell needs no second request.
    await t.service.ingestSolarBaseline({ ...INPUT, siteId: "s2", latitude: 32.0801 }, SITE);
    expect(t.requestRange).toHaveBeenCalledTimes(1);
    // PVGIS is back: its answer wins again.
    t.getForecast.mockResolvedValue(pvgis);
    expect((await t.service.ingestSolarBaseline(INPUT, SITE))?.source).toBe("PVGIS_V5_3");
  });

  it("tries the air temperature again before giving up a finished CAMS job", async () => {
    const t = setup();
    t.getForecast.mockResolvedValue(rough);
    await t.service.ingestSolarBaseline(INPUT, SITE);
    t.airHours.mockRejectedValueOnce({ statusCode: 429 });
    await t.finishJob();
    expect(t.climates.size).toBe(1);
    t.climates.clear();
    t.airHours.mockRejectedValue({ statusCode: 429 });
    await expect(t.finishJob()).rejects.toEqual({ statusCode: 429 });
    expect(t.climates.size).toBe(0);
  });

  it("works without the rough estimate too (SOLAR_PROVIDER_MODE=real)", async () => {
    const t = setup({ chain: ["pvgis"] });
    t.getForecast.mockRejectedValue(new Error("down"));
    expect(await t.service.ingestSolarBaseline(INPUT, SITE)).toBeNull();
    await t.finishJob();
    expect((await t.service.ingestSolarBaseline(INPUT, SITE))?.source).toMatch(/^CAMS_/);
  });

  it("stores and requests nothing for an unchecked site or in mock mode", async () => {
    const anonymous = setup();
    anonymous.getForecast.mockResolvedValue(rough);
    expect((await anonymous.service.ingestSolarBaseline(INPUT))?.source).toBe("PVGIS_MOCK");
    const mock = setup({ chain: ["mock"] });
    mock.getForecast.mockResolvedValue(rough);
    expect((await mock.service.ingestSolarBaseline(INPUT, SITE))?.source).toBe("PVGIS_MOCK");
    for (const t of [anonymous, mock]) {
      expect(t.requestRange).not.toHaveBeenCalled();
      expect(t.prisma.siteExpectedProduction.findUnique).not.toHaveBeenCalled();
      expect(t.prisma.solarClimate.findUnique).not.toHaveBeenCalled();
    }
  });

  it("still answers when the database does not", async () => {
    const t = setup();
    t.getForecast.mockResolvedValue(pvgis);
    t.prisma.siteExpectedProduction.findUnique.mockRejectedValue(new Error("db"));
    t.prisma.siteExpectedProduction.upsert.mockRejectedValue(new Error("db"));
    expect((await t.service.ingestSolarBaseline(INPUT, SITE))?.expectedDailyKwh).toBe(44);
  });
});

it("tells a modelled expectation from a stand-in", () => {
  expect(["PVGIS_V5_2", "CAMS_2023_2025"].every(isModelledExpectation)).toBe(true);
  expect(["PVGIS_MOCK", "fallback", undefined].some(isModelledExpectation)).toBe(false);
});
