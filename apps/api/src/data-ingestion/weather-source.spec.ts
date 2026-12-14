import { WeatherIngestionService, weatherSourceOf } from "./weather-ingestion.service";
import { ProviderNormalizerService } from "./provider-normalizer.service";
import type { WeatherProvider, WeatherSnapshotInput } from "../integrations/providers/contracts/weather-provider.interface";

describe("weatherSourceOf", () => {
  it("is observed only when the provider returned temperature and cloud cover", () => {
    expect(weatherSourceOf({ currentObserved: true })).toBe("observed");
  });

  it.each([[{ currentObserved: false }], [null], [undefined], [{} as { currentObserved: boolean }]])(
    "is defaulted for %j (fallback values or a cached snapshot without the flag)",
    (snapshot) => {
      expect(weatherSourceOf(snapshot)).toBe("defaulted");
    }
  );
});

describe("WeatherIngestionService.currentObserved", () => {
  const ingest = (raw: Record<string, unknown>) => {
    const provider = { getSnapshot: async () => ({ source: "test", ...raw }) } as unknown as WeatherProvider;
    return new WeatherIngestionService(provider, new ProviderNormalizerService()).ingestWeather({
      siteId: "s",
      latitude: 32,
      longitude: 34.8
    } as WeatherSnapshotInput);
  };

  it("is true when temperature and cloud cover are numbers", async () => {
    expect((await ingest({ temperature: 30, cloudCover: 10 }))?.currentObserved).toBe(true);
  });

  it.each([[{ temperature: 30 }], [{ cloudCover: 10 }], [{ temperature: Number.NaN, cloudCover: 10 }]])(
    "is false when a value was filled in (%j)",
    async (raw) => {
      expect((await ingest(raw))?.currentObserved).toBe(false);
    }
  );
});
