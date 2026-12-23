import { FreshnessPolicyService } from "../data-ingestion/freshness-policy.service";
import { DashboardService } from "./dashboard.service";

describe("DashboardService cached snapshot", () => {
  const fetchedAt = new Date(Date.now() - 60_000);
  const payload = { siteId: "s1", latitude: 32, longitude: 35, systemSizeKw: 10, timezone: "Asia/Jerusalem" };

  /** Counts provider calls; they answer nothing, so a rebuild ends in the snapshot fallback. */
  function setup() {
    const ingestWeather = jest.fn().mockResolvedValue(null);
    const service = new DashboardService(
      {} as never,
      { getCurrentSnapshot: jest.fn().mockResolvedValue({ fetchedAt, aggregateJson: { siteId: "s1" } }) } as never,
      new FreshnessPolicyService(),
      { ingestWeather } as never,
      { ingestSolarBaseline: jest.fn().mockResolvedValue(null) } as never,
      { ingestAirQuality: jest.fn().mockResolvedValue(null) } as never,
      { evaluateDashboard: jest.fn().mockReturnValue({}) } as never,
      { load: jest.fn().mockResolvedValue(null) } as never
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

  it("rebuilds after the owner edits the system, such as the cleaning date (X46)", async () => {
    expect(await aggregate(1000)).toBe(1);
  });
});
