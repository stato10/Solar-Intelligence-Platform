import type { GeolocationProviderOrchestratorService } from "../integrations/providers/strategy/geolocation-provider-orchestrator.service";
import type { PrismaService } from "../prisma/prisma.service";
import { SiteCountryService } from "./site-country.service";

function setup(site: { latitude: number; longitude: number; countryCode: string | null } | null, reverse: jest.Mock) {
  const updateMany = jest.fn().mockResolvedValue({ count: 1 });
  const prisma = { site: { findUnique: jest.fn().mockResolvedValue(site), updateMany } } as unknown as PrismaService;
  const geo = { reverse } as unknown as GeolocationProviderOrchestratorService;
  return { service: new SiteCountryService(prisma, geo), updateMany };
}

describe("SiteCountryService", () => {
  it("returns the stored country without geocoding", async () => {
    const reverse = jest.fn();
    const { service } = setup({ latitude: 32, longitude: 35, countryCode: "IL" }, reverse);
    expect(await service.resolve("s1")).toBe("IL");
    expect(reverse).not.toHaveBeenCalled();
  });

  it("reverse-geocodes once and stores the upper-case code for the same coordinates", async () => {
    const { service, updateMany } = setup(
      { latitude: 32, longitude: 35, countryCode: null },
      jest.fn().mockResolvedValue({ countryCode: "il", source: "OPENCAGE" })
    );
    expect(await service.resolve("s1")).toBe("IL");
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: "s1", latitude: 32, longitude: 35, countryCode: null },
      data: { countryCode: "IL" }
    });
  });

  it("is unknown when geocoding fails or returns no valid code", async () => {
    expect(await setup({ latitude: 0, longitude: 0, countryCode: null }, jest.fn().mockRejectedValue(new Error("down"))).service.resolve("s1")).toBeUndefined();
    const bad = setup({ latitude: 0, longitude: 0, countryCode: null }, jest.fn().mockResolvedValue({ countryCode: "ISR", source: "OPENCAGE" }));
    expect(await bad.service.resolve("s1")).toBeUndefined();
    expect(bad.updateMany).not.toHaveBeenCalled();
  });

  it("never takes or stores a country from the mock geocoder (a Cyprus site is not IL)", async () => {
    const mock = setup({ latitude: 34.7, longitude: 33.0, countryCode: null }, jest.fn().mockResolvedValue({ countryCode: "il", source: "OPENCAGE_MOCK" }));
    expect(await mock.service.resolve("s1")).toBeUndefined();
    expect(mock.updateMany).not.toHaveBeenCalled();
  });
});
