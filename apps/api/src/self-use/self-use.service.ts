import { Injectable } from "@nestjs/common";
import { selfUseBasis, type SelfUse } from "../engine/loss.engine";
import { PrismaService } from "../prisma/prisma.service";
import { measuredSelfUsePercent } from "./measured-self-use";
import { estimateSelfUsePercent } from "./self-use-estimate";

/** A whole year, so summer and winter both count. */
const WINDOW_MS = 365 * 24 * 60 * 60 * 1000;

/**
 * The one self-use share behind every money value of a site (ADR-0016):
 * the meter, else the owner's own figure, else an estimate.
 */
@Injectable()
export class SelfUseService {
  constructor(private readonly prisma: PrismaService) {}

  /** No ownership check here: callers gate access first. */
  async forSite(siteId: string, ownerPercent: number | null): Promise<SelfUse> {
    const measured = await this.measured(siteId);
    if (measured !== null) return { selfUsePercent: measured, selfUseSource: "measured" };
    if (ownerPercent !== null) return selfUseBasis(ownerPercent);
    const estimated = await this.estimated(siteId);
    return estimated === null ? selfUseBasis(null) : { selfUsePercent: estimated, selfUseSource: "estimated" };
  }

  private async measured(siteId: string): Promise<number | null> {
    const connection = await this.prisma.inverterConnection.findUnique({ where: { siteId }, select: { vendor: true } });
    if (!connection) return null;
    const days = await this.prisma.siteDayExport.findMany({
      where: { siteId, source: connection.vendor, date: { gte: new Date(Date.now() - WINDOW_MS) } },
      orderBy: { date: "asc" },
      select: { producedWh: true, exportedWh: true }
    });
    return measuredSelfUsePercent(days);
  }

  private async estimated(siteId: string): Promise<number | null> {
    const site = await this.prisma.site.findUnique({
      where: { id: siteId },
      select: {
        latitude: true,
        countryCode: true,
        timezone: true,
        solarSystems: { where: { isActive: true }, select: { systemSizeKw: true } },
        deviceProfile: { select: { hasEv: true } },
        batteries: { select: { nominalCapacityKwh: true, usableCapacityKwh: true } }
      }
    });
    if (!site) return null;
    return estimateSelfUsePercent({
      latitude: site.latitude,
      countryCode: site.countryCode,
      timezone: site.timezone,
      systemSizeKw: site.solarSystems.reduce((sum, s) => sum + s.systemSizeKw, 0),
      hasEv: site.deviceProfile?.hasEv ?? false,
      batteries: site.batteries
    });
  }
}
