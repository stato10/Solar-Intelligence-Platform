import { Injectable } from "@nestjs/common";
import { decimalToNumber } from "../../../common/decimal";
import { lockSite } from "../../common/lock-site";
import { PageOf, PageWindow } from "../../common/pagination";
import { Prisma, PrismaService } from "../../../prisma/prisma.service";
import { CreateTariffDto } from "../dto/create-tariff.dto";
import { UpdateTariffDto } from "../dto/update-tariff.dto";
import { TariffEntity } from "../entities/tariff.entity";
import { TariffsListFilter, TariffsRepository } from "./tariffs.repository";

function toTariffEntity(model: {
  id: string;
  siteId: string;
  selfConsumptionRate: Prisma.Decimal | number;
  exportRate: Prisma.Decimal | number;
  selfUsePercent: number | null;
  currency: string;
  effectiveFrom: Date;
}): TariffEntity {
  return {
    id: model.id,
    siteId: model.siteId,
    selfConsumptionRate: decimalToNumber(model.selfConsumptionRate),
    exportRate: decimalToNumber(model.exportRate),
    selfUsePercent: model.selfUsePercent,
    currency: model.currency,
    effectiveFrom: model.effectiveFrom.toISOString()
  };
}

@Injectable()
export class PrismaTariffsRepository implements TariffsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findPage(filter: TariffsListFilter, window: PageWindow): Promise<PageOf<TariffEntity>> {
    const where: Prisma.TariffWhereInput = {
      ...(filter.siteId ? { siteId: filter.siteId } : {}),
      ...(filter.currency ? { currency: filter.currency } : {}),
      ...(filter.ownerUserId ? { site: { userId: filter.ownerUserId } } : {})
    };
    const [tariffs, total] = await this.prisma.$transaction([
      this.prisma.tariff.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: window.skip,
        take: window.take
      }),
      this.prisma.tariff.count({ where })
    ]);
    return { items: tariffs.map(toTariffEntity), total };
  }

  async findById(id: string): Promise<TariffEntity | null> {
    const tariff = await this.prisma.tariff.findUnique({
      where: { id }
    });
    return tariff ? toTariffEntity(tariff) : null;
  }

  async findBySiteId(siteId: string): Promise<TariffEntity | null> {
    const tariff = await this.prisma.tariff.findFirst({
      where: { siteId }
    });
    return tariff ? toTariffEntity(tariff) : null;
  }

  async createFirst(payload: CreateTariffDto): Promise<TariffEntity | null> {
    const tariff = await this.prisma.$transaction(async (tx) => {
      await lockSite(tx, payload.siteId);
      const existing = await tx.tariff.findFirst({ where: { siteId: payload.siteId }, select: { id: true } });
      if (existing) return null;
      return tx.tariff.create({
        data: {
          ...payload,
          effectiveFrom: new Date(payload.effectiveFrom),
          effectiveUntil: null,
          isActive: true
        }
      });
    });
    return tariff ? toTariffEntity(tariff) : null;
  }

  async update(id: string, payload: UpdateTariffDto): Promise<TariffEntity> {
    const tariff = await this.prisma.tariff.update({
      where: { id },
      data: {
        ...(payload.siteId !== undefined ? { siteId: payload.siteId } : {}),
        ...(payload.selfConsumptionRate !== undefined
          ? { selfConsumptionRate: payload.selfConsumptionRate }
          : {}),
        ...(payload.exportRate !== undefined ? { exportRate: payload.exportRate } : {}),
        ...(payload.selfUsePercent !== undefined ? { selfUsePercent: payload.selfUsePercent } : {}),
        ...(payload.currency !== undefined ? { currency: payload.currency } : {}),
        ...(payload.effectiveFrom !== undefined
          ? { effectiveFrom: new Date(payload.effectiveFrom) }
          : {})
      }
    });
    return toTariffEntity(tariff);
  }
}
