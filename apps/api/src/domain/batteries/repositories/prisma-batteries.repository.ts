import { Injectable } from "@nestjs/common";
import { readStoredProvenance } from "../../../common/provenance";
import { Prisma, PrismaService } from "../../../prisma/prisma.service";
import type { PageOf, PageWindow } from "../../common/pagination";
import type { BatteryEntity } from "../entities/battery.entity";
import type { BatteriesListFilter, BatteriesRepository, BatteryWrite } from "./batteries.repository";

type BatteryRow = Prisma.BatteryGetPayload<object>;

/** Prisma "record to update/delete not found" (e.g. deleted by a concurrent request). */
function isNotFound(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2025";
}

const iso = (value: Date | null) => value?.toISOString() ?? null;

export function toBatteryEntity(row: BatteryRow): BatteryEntity {
  return {
    id: row.id,
    siteId: row.siteId,
    label: row.label,
    manufacturer: row.manufacturer,
    model: row.model,
    serialNumber: row.serialNumber,
    chemistry: row.chemistry,
    manufacturedAt: iso(row.manufacturedAt),
    installedAt: iso(row.installedAt),
    nominalCapacityKwh: row.nominalCapacityKwh,
    usableCapacityKwh: row.usableCapacityKwh,
    nominalVoltageV: row.nominalVoltageV,
    maxChargeKw: row.maxChargeKw,
    maxDischargeKw: row.maxDischargeKw,
    roundTripEfficiencyPercent: row.roundTripEfficiencyPercent,
    stateOfHealthPercent: row.stateOfHealthPercent,
    stateOfHealthMeasuredAt: iso(row.stateOfHealthMeasuredAt),
    cycleCount: row.cycleCount,
    firmwareVersion: row.firmwareVersion,
    carbonFootprintKgCo2ePerKwh: row.carbonFootprintKgCo2ePerKwh,
    recycledContentPercent: row.recycledContentPercent,
    warrantyYears: row.warrantyYears,
    warrantyThroughputMwh: row.warrantyThroughputMwh,
    passportUrl: row.passportUrl,
    dataAccessLevel: row.dataAccessLevel,
    provenance: readStoredProvenance(row.provenance),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  };
}

function toData(values: BatteryWrite) {
  const { provenance, ...rest } = values;
  // A plain JSON copy: FieldProvenance has optional keys, which Prisma's JSON
  // input type does not accept as-is.
  const json: Prisma.InputJsonObject = JSON.parse(JSON.stringify(provenance));
  return { ...rest, provenance: json };
}

@Injectable()
export class PrismaBatteriesRepository implements BatteriesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findPage(filter: BatteriesListFilter, window: PageWindow): Promise<PageOf<BatteryEntity>> {
    const where: Prisma.BatteryWhereInput = {
      site: { userId: filter.ownerUserId },
      ...(filter.siteId ? { siteId: filter.siteId } : {})
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.battery.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: window.skip,
        take: window.take
      }),
      this.prisma.battery.count({ where })
    ]);
    return { items: rows.map(toBatteryEntity), total };
  }

  async findById(id: string): Promise<BatteryEntity | null> {
    const row = await this.prisma.battery.findUnique({ where: { id } });
    return row ? toBatteryEntity(row) : null;
  }

  async create(siteId: string, values: BatteryWrite): Promise<BatteryEntity> {
    const row = await this.prisma.battery.create({ data: { siteId, ...toData(values) } });
    return toBatteryEntity(row);
  }

  async update(id: string, values: BatteryWrite): Promise<BatteryEntity | null> {
    try {
      const row = await this.prisma.battery.update({ where: { id }, data: toData(values) });
      return toBatteryEntity(row);
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async delete(id: string): Promise<boolean> {
    try {
      await this.prisma.$transaction(async (tx) => {
        const { siteId } = await tx.battery.delete({ where: { id }, select: { siteId: true } });
        // Else the self-use estimate would count the battery ticked in onboarding again.
        if ((await tx.battery.count({ where: { siteId } })) === 0) {
          await tx.siteDeviceProfile.updateMany({ where: { siteId }, data: { hasBattery: false } });
        }
      });
      return true;
    } catch (error) {
      if (isNotFound(error)) return false;
      throw error;
    }
  }
}
