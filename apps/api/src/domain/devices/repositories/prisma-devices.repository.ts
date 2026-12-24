import { Injectable } from "@nestjs/common";
import { PageOf, PageWindow } from "../../common/pagination";
import { Prisma, PrismaService } from "../../../prisma/prisma.service";
import { CreateDeviceProfileDto } from "../dto/create-device-profile.dto";
import { UpdateDeviceProfileDto } from "../dto/update-device-profile.dto";
import { DeviceProfileEntity } from "../entities/device-profile.entity";
import { DevicesListFilter, DevicesRepository } from "./devices.repository";

function toFlexibleLoadShiftingPossible(level: number): boolean {
  return level >= 3;
}

function toDeviceProfileEntity(model: {
  id: string;
  siteId: string;
  hasBoiler: boolean;
  hasEv: boolean;
  hasDishwasher: boolean;
  hasWashingMachine: boolean;
  hasAc: boolean;
  hasBattery: boolean;
  usageFlexibilityLevel: number;
  flexibleLoadShiftingPossible: boolean;
  createdAt: Date;
}): DeviceProfileEntity {
  return {
    id: model.id,
    siteId: model.siteId,
    hasBoiler: model.hasBoiler,
    hasEv: model.hasEv,
    hasDishwasher: model.hasDishwasher,
    hasWashingMachine: model.hasWashingMachine,
    hasAc: model.hasAc,
    hasBattery: model.hasBattery,
    usageFlexibilityLevel: model.usageFlexibilityLevel,
    createdAt: model.createdAt.toISOString()
  };
}

@Injectable()
export class PrismaDevicesRepository implements DevicesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findPage(filter: DevicesListFilter, window: PageWindow): Promise<PageOf<DeviceProfileEntity>> {
    const where: Prisma.SiteDeviceProfileWhereInput = {
      ...(filter.siteId ? { siteId: filter.siteId } : {}),
      ...(filter.ownerUserId ? { site: { userId: filter.ownerUserId } } : {})
    };
    const [profiles, total] = await this.prisma.$transaction([
      this.prisma.siteDeviceProfile.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: window.skip,
        take: window.take
      }),
      this.prisma.siteDeviceProfile.count({ where })
    ]);
    return { items: profiles.map(toDeviceProfileEntity), total };
  }

  async findById(id: string): Promise<DeviceProfileEntity | null> {
    const profile = await this.prisma.siteDeviceProfile.findUnique({
      where: { id }
    });
    return profile ? toDeviceProfileEntity(profile) : null;
  }

  async findBySiteId(siteId: string): Promise<DeviceProfileEntity | null> {
    const profile = await this.prisma.siteDeviceProfile.findUnique({
      where: { siteId }
    });
    return profile ? toDeviceProfileEntity(profile) : null;
  }

  async create(payload: CreateDeviceProfileDto): Promise<DeviceProfileEntity> {
    const profile = await this.prisma.siteDeviceProfile.create({
      data: {
        siteId: payload.siteId,
        hasBoiler: payload.hasBoiler,
        hasEv: payload.hasEv,
        hasDishwasher: payload.hasDishwasher,
        hasWashingMachine: payload.hasWashingMachine,
        hasAc: payload.hasAc,
        hasBattery: payload.hasBattery ?? false,
        // Fields not currently represented by v1 DTOs remain deterministic defaults.
        usageFlexibilityLevel: payload.usageFlexibilityLevel,
        flexibleLoadShiftingPossible: toFlexibleLoadShiftingPossible(
          payload.usageFlexibilityLevel
        ),
        openToUpgrades: true,
        homeOccupancyProfile: "mixed"
      }
    });
    return toDeviceProfileEntity(profile);
  }

  async update(id: string, payload: UpdateDeviceProfileDto): Promise<DeviceProfileEntity> {
    const profile = await this.prisma.siteDeviceProfile.update({
      where: { id },
      data: {
        ...(payload.siteId !== undefined ? { siteId: payload.siteId } : {}),
        ...(payload.hasBoiler !== undefined ? { hasBoiler: payload.hasBoiler } : {}),
        ...(payload.hasEv !== undefined ? { hasEv: payload.hasEv } : {}),
        ...(payload.hasDishwasher !== undefined
          ? { hasDishwasher: payload.hasDishwasher }
          : {}),
        ...(payload.hasWashingMachine !== undefined
          ? { hasWashingMachine: payload.hasWashingMachine }
          : {}),
        ...(payload.hasAc !== undefined ? { hasAc: payload.hasAc } : {}),
        ...(payload.hasBattery !== undefined ? { hasBattery: payload.hasBattery } : {}),
        ...(payload.usageFlexibilityLevel !== undefined
          ? {
              usageFlexibilityLevel: payload.usageFlexibilityLevel,
              flexibleLoadShiftingPossible: toFlexibleLoadShiftingPossible(
                payload.usageFlexibilityLevel
              )
            }
          : {})
      }
    });
    return toDeviceProfileEntity(profile);
  }
}
