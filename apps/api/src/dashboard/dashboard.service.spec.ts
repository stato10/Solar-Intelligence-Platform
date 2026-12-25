import { FreshnessPolicyService } from "../data-ingestion/freshness-policy.service";
import { DashboardService, resolveTariff } from "./dashboard.service";

describe("DashboardService cached snapshot", () => {
  const fetchedAt = new Date(Date.now() - 60_000);
  const payload = { siteId: "s1", latitude: 32, longitude: 35, systemSizeKw: 10, timezone: "Asia/Jerusalem" };

  /** Counts provider calls; they answer nothing, so a rebuild ends in the snapshot fallback. */
  function setup(storedTariff: unknown = resolveTariff(undefined), improvable = false) {
    const canImprove = jest.fn().mockResolvedValue(improvable);
    const ingestWeather = jest.fn().mockResolvedValue(null);
    const service = new DashboardService(
      {} as never,
      { getCurrentSnapshot: jest.fn().mockResolvedValue({ fetchedAt, aggregateJson: { siteId: "s1", tariff: storedTariff } }) } as never,
      new FreshnessPolicyService(),
      { ingestWeather } as never,
      { ingestSolarBaseline: jest.fn().mockResolvedValue(null), canImprove } as never,
      { ingestAirQuality: jest.fn().mockResolvedValue(null) } as never,
      {} as never,
      { forSite: jest.fn().mockResolvedValue(null) } as never
    );
    return { service, ingestWeather };
  }
  const aggregate = async (editedMsAfterSnapshot: number) => {
    const { service, ingestWeather } = setup();
    await service
      .aggregate(payload, undefined, {
        persistence: "site",
        systemUpdatedAt: new Date(fetchedAt.getTime() + editedMsAfterSnapshot).toISOString()
      })
      .catch(() => undefined);
    return ingestWeather.mock.calls.length;
  };

  it("reuses a fresh snapshot of the current system", async () => {
    expect(await aggregate(-1000)).toBe(0);
  });

  it("rebuilds when the rates or the self-use share changed, or the snapshot has none (X50)", async () => {
    const tariff = { currency: "ILS", importRate: 0.6, exportRate: 0.2, selfUsePercent: 40 };
    const rebuilds = async (stored: unknown) => {
      const { service, ingestWeather } = setup(stored);
      await service.aggregate({ ...payload, tariff }, undefined, { persistence: "site" }).catch(() => undefined);
      return ingestWeather.mock.calls.length;
    };
    expect(await rebuilds(resolveTariff(tariff))).toBe(0);
    expect(await rebuilds(resolveTariff({ ...tariff, selfUsePercent: 55 }))).toBe(1);
    expect(await rebuilds(resolveTariff({ ...tariff, importRate: 0.5 }))).toBe(1);
    // The default is also 40, but it is a guess and the screen says so.
    expect(await rebuilds(resolveTariff({ ...tariff, selfUsePercent: undefined }))).toBe(1);
    // A saved tariff equal to the default rates: they are now the owner's.
    expect(await rebuilds({ ...resolveTariff(tariff), ratesSource: "default" })).toBe(1);
    expect(await rebuilds(undefined)).toBe(1);
    // A meter now confirms the same 40 %: the note on the screen changes.
    expect(await rebuilds(resolveTariff(tariff, { selfUsePercent: 40, selfUseSource: "measured" }))).toBe(1);
  });

  it("rebuilds at once when the rough expected production can be replaced (ADR-0020)", async () => {
    const { service, ingestWeather } = setup(resolveTariff(undefined), true);
    await service.aggregate(payload, undefined, { persistence: "site" }).catch(() => undefined);
    expect(ingestWeather).toHaveBeenCalledTimes(1);
  });

  it("rebuilds after the owner edits the system, such as the cleaning date (X46)", async () => {
    expect(await aggregate(1000)).toBe(1);
  });

  it("dates a snapshot by when its inputs were read, and stores no score for unknown dirt", async () => {
    const saveCurrentSnapshot = jest.fn().mockResolvedValue(null);
    const saveDailySummary = jest.fn().mockResolvedValue(null);
    let providerAnsweredAt = 0;
    const engineData = { soiling: { basis: "unknown", score: 100 }, heat: { score: 90 }, benchmark: {}, financial: {} };
    const service = new DashboardService(
      { calculateV1: jest.fn().mockResolvedValue({ data: engineData, meta: {} }) } as never,
      {
        getCurrentSnapshot: jest.fn().mockResolvedValue(null),
        siteExists: jest.fn().mockResolvedValue(true),
        saveCurrentSnapshot,
        saveDailySummary
      } as never,
      new FreshnessPolicyService(),
      {
        ingestWeather: jest.fn(async () => {
          await new Promise((resolve) => setTimeout(resolve, 20));
          providerAnsweredAt = Date.now();
          return null;
        })
      } as never,
      {
        ingestSolarBaseline: jest.fn().mockResolvedValue({ expectedDailyKwh: 40, expectedWeeklyKwh: 280, expectedMonthlyKwh: 1200 })
      } as never,
      { ingestAirQuality: jest.fn().mockResolvedValue(null) } as never,
      {} as never,
      { forSite: jest.fn().mockResolvedValue(null) } as never
    );
    await service.aggregate(payload, undefined, { persistence: "site" });
    await new Promise((resolve) => setImmediate(resolve));

    expect(saveCurrentSnapshot.mock.calls[0][0].fetchedAt.getTime()).toBeLessThan(providerAnsweredAt);
    expect(saveDailySummary.mock.calls[0][0].soilingScore).toBeNull();
  });
});
