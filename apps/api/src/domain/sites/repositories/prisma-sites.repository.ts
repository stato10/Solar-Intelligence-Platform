import { Injectable } from "@nestjs/common";
import { PageOf, PageWindow } from "../../common/pagination";
import { Prisma, PrismaService } from "../../../prisma/prisma.service";
import { CreateSiteDto } from "../dto/create-site.dto";
import { UpdateSiteDto } from "../dto/update-site.dto";
import { SiteEntity } from "../entities/site.entity";
import { SitesListFilter, SitesRepository } from "./sites.repository";

function toSiteEntity(model: {
  id: string;
  userId: string;
  siteName: string;
  address: string;
  latitude: number;
  longitude: number;
  timezone: string;
  countryCode: string | null;
  createdAt: Date;
}): SiteEntity {
  return {
    id: model.id,
    userId: model.userId,
    siteName: model.siteName,
    address: model.address,
    latitude: model.latitude,
    longitude: model.longitude,
    timezone: model.timezone,
    countryCode: model.countryCode,
    createdAt: model.createdAt.toISOString()
  };
}

@Injectable()
export class PrismaSitesRepository implements SitesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findPage(filter: SitesListFilter, window: PageWindow): Promise<PageOf<SiteEntity>> {
    const where: Prisma.SiteWhereInput = {
      ...(filter.userId ? { userId: filter.userId } : {}),
      ...(filter.search
        ? {
            OR: [
              { siteName: { contains: filter.search, mode: "insensitive" } },
              { address: { contains: filter.search, mode: "insensitive" } }
            ]
          }
        : {})
    };
    const [sites, total] = await this.prisma.$transaction([
      this.prisma.site.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: window.skip,
        take: window.take
      }),
      this.prisma.site.count({ where })
    ]);
    return { items: sites.map(toSiteEntity), total };
  }

  async findById(id: string): Promise<SiteEntity | null> {
    const site = await this.prisma.site.findUnique({
      where: { id }
    });
    return site ? toSiteEntity(site) : null;
  }

  async create(payload: CreateSiteDto & { userId: string }): Promise<SiteEntity> {
    const site = await this.prisma.site.create({
      data: {
        userId: payload.userId,
        siteName: payload.siteName,
        address: payload.address,
        latitude: payload.latitude,
        longitude: payload.longitude,
        timezone: payload.timezone
      }
    });
    return toSiteEntity(site);
  }

  async update(id: string, payload: UpdateSiteDto): Promise<SiteEntity> {
    const site = await this.prisma.site.update({
      where: { id },
      data: {
        ...(payload.siteName !== undefined ? { siteName: payload.siteName } : {}),
        ...(payload.address !== undefined ? { address: payload.address } : {}),
        ...(payload.latitude !== undefined ? { latitude: payload.latitude } : {}),
        ...(payload.longitude !== undefined ? { longitude: payload.longitude } : {}),
        ...(payload.timezone !== undefined ? { timezone: payload.timezone } : {}),
        // New coordinates may be in another country; re-resolved on next use.
        ...(payload.latitude !== undefined || payload.longitude !== undefined ? { countryCode: null } : {})
      }
    });
    return toSiteEntity(site);
  }
}
