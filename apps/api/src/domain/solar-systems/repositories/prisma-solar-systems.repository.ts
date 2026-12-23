import { Injectable } from "@nestjs/common";
import { lockSite } from "../../common/lock-site";
import { PageOf, PageWindow } from "../../common/pagination";
import { Prisma, PrismaService } from "../../../prisma/prisma.service";
import { CreateSolarSystemDto } from "../dto/create-solar-system.dto";
import { UpdateSolarSystemDto } from "../dto/update-solar-system.dto";
import { SolarSystemEntity } from "../entities/solar-system.entity";
import { SolarSystemsListFilter, SolarSystemsRepository } from "./solar-systems.repository";

function toSolarSystemEntity(model: {
  id: string;
  siteId: string;
  systemSizeKw: number;
  tilt: number;
  azimuth: number;
  panelWattage: number;
  panelEfficiency: number;
  panelCount: number | null;
  panelType: string | null;
  inverterType: string | null;
  installationDate: Date | null;
  lastCleaningDate: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): SolarSystemEntity {
  return {
    id: model.id,
    siteId: model.siteId,
    systemSizeKw: model.systemSizeKw,
    tilt: model.tilt,
    azimuth: model.azimuth,
    panelWattage: model.panelWattage,
    panelEfficiency: model.panelEfficiency,
    panelCount: model.panelCount ?? undefined,
    panelType: model.panelType ?? undefined,
    inverterType: model.inverterType ?? undefined,
    installationDate: model.installationDate?.toISOString() ?? undefined,
    lastCleaningDate: model.lastCleaningDate?.toISOString() ?? null,
    createdAt: model.createdAt.toISOString(),
    updatedAt: model.updatedAt.toISOString()
  };
}

@Injectable()
export class PrismaSolarSystemsRepository implements SolarSystemsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findPage(filter: SolarSystemsListFilter, window: PageWindow): Promise<PageOf<SolarSystemEntity>> {
    const where: Prisma.SolarSystemWhereInput = {
      ...(filter.siteId ? { siteId: filter.siteId } : {}),
      ...(filter.ownerUserId ? { site: { userId: filter.ownerUserId } } : {})
    };
    const [systems, total] = await this.prisma.$transaction([
      this.prisma.solarSystem.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: window.skip,
        take: window.take
      }),
      this.prisma.solarSystem.count({ where })
    ]);
    return { items: systems.map(toSolarSystemEntity), total };
  }

  async findById(id: string): Promise<SolarSystemEntity | null> {
    const system = await this.prisma.solarSystem.findUnique({
      where: { id }
    });
    return system ? toSolarSystemEntity(system) : null;
  }

  async findBySiteId(siteId: string): Promise<SolarSystemEntity | null> {
    const system = await this.prisma.solarSystem.findFirst({
      where: { siteId }
    });
    return system ? toSolarSystemEntity(system) : null;
  }

  async sumActiveCapacityKw(siteId: string): Promise<number | null> {
    const result = await this.prisma.solarSystem.aggregate({
      where: { siteId, isActive: true },
      _sum: { systemSizeKw: true }
    });
    return result._sum.systemSizeKw;
  }

  async createFirst(payload: CreateSolarSystemDto): Promise<SolarSystemEntity | null> {
    const { lastCleaningDate, installationDate, ...rest } = payload;
    const system = await this.prisma.$transaction(async (tx) => {
      await lockSite(tx, payload.siteId);
      const existing = await tx.solarSystem.findFirst({ where: { siteId: payload.siteId }, select: { id: true } });
      if (existing) return null;
      return tx.solarSystem.create({
        data: {
          ...rest,
          lastCleaningDate: lastCleaningDate ? new Date(lastCleaningDate) : null,
          ...(installationDate !== undefined
            ? { installationDate: new Date(installationDate) }
            : {})
        }
      });
    });
    return system ? toSolarSystemEntity(system) : null;
  }

  async update(id: string, payload: UpdateSolarSystemDto): Promise<SolarSystemEntity> {
    const system = await this.prisma.solarSystem.update({
      where: { id },
      data: {
        ...(payload.siteId !== undefined ? { siteId: payload.siteId } : {}),
        ...(payload.systemSizeKw !== undefined ? { systemSizeKw: payload.systemSizeKw } : {}),
        ...(payload.tilt !== undefined ? { tilt: payload.tilt } : {}),
        ...(payload.azimuth !== undefined ? { azimuth: payload.azimuth } : {}),
        ...(payload.panelWattage !== undefined ? { panelWattage: payload.panelWattage } : {}),
        ...(payload.panelEfficiency !== undefined
          ? { panelEfficiency: payload.panelEfficiency }
          : {}),
        ...(payload.panelCount !== undefined ? { panelCount: payload.panelCount } : {}),
        ...(payload.panelType !== undefined ? { panelType: payload.panelType } : {}),
        ...(payload.inverterType !== undefined ? { inverterType: payload.inverterType } : {}),
        ...(payload.installationDate !== undefined
          ? { installationDate: new Date(payload.installationDate) }
          : {}),
        ...(payload.lastCleaningDate !== undefined
          ? {
              lastCleaningDate:
                payload.lastCleaningDate === null ? null : new Date(payload.lastCleaningDate)
            }
          : {})
      }
    });
    return toSolarSystemEntity(system);
  }
}
