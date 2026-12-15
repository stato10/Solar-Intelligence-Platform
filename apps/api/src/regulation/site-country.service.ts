import { Injectable, Logger } from "@nestjs/common";
import { GeolocationProviderOrchestratorService } from "../integrations/providers/strategy/geolocation-provider-orchestrator.service";
import { PrismaService } from "../prisma/prisma.service";

const ISO_ALPHA2 = /^[A-Za-z]{2}$/;
/** A mock geocoder answers a fixed country for any coordinates (TECH_DEBT X21). */
const isMockSource = (source: unknown): boolean => typeof source !== "string" || /mock/i.test(source);

/**
 * The country of a site, for matching regulatory rules (ADR-0009). Resolved
 * on the server by reverse geocoding the stored coordinates, then cached on
 * the site. Never taken from the client. Best effort: on any failure the
 * country is unknown, so no jurisdiction-bound rule binds.
 */
@Injectable()
export class SiteCountryService {
  private readonly logger = new Logger(SiteCountryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly geolocation: GeolocationProviderOrchestratorService
  ) {}

  async resolve(siteId: string): Promise<string | undefined> {
    const site = await this.prisma.site.findUnique({
      where: { id: siteId },
      select: { latitude: true, longitude: true, countryCode: true }
    });
    if (!site) return undefined;
    if (site.countryCode) return site.countryCode;
    let code: string | undefined;
    try {
      const result = await this.geolocation.reverse({ latitude: site.latitude, longitude: site.longitude });
      // Only a real provider's answer is a country; the mock fallback is not.
      code = isMockSource(result.source) ? undefined : result.countryCode;
    } catch (error) {
      this.logger.warn(`Reverse geocoding failed for a site: ${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    }
    if (!code || !ISO_ALPHA2.test(code)) return undefined;
    const country = code.toUpperCase();
    // Only store it if the coordinates did not change in the meantime.
    await this.prisma.site.updateMany({
      where: { id: siteId, latitude: site.latitude, longitude: site.longitude, countryCode: null },
      data: { countryCode: country }
    });
    return country;
  }
}
