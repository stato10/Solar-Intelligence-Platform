import { PageOf, PageWindow } from "../../common/pagination";
import { CreateTariffDto } from "../dto/create-tariff.dto";
import { UpdateTariffDto } from "../dto/update-tariff.dto";
import { TariffEntity } from "../entities/tariff.entity";

export const TARIFFS_REPOSITORY = Symbol("TARIFFS_REPOSITORY");

export interface TariffsListFilter {
  siteId?: string;
  currency?: string;
  /** Only rows whose site belongs to this user. */
  ownerUserId?: string;
}

export interface TariffsRepository {
  findPage(filter: TariffsListFilter, window: PageWindow): Promise<PageOf<TariffEntity>>;
  findById(id: string): Promise<TariffEntity | null>;
  findBySiteId(siteId: string): Promise<TariffEntity | null>;
  /** Null when the site already has a tariff; safe when two requests create one at the same time. */
  createFirst(payload: CreateTariffDto): Promise<TariffEntity | null>;
  update(id: string, payload: UpdateTariffDto): Promise<TariffEntity>;
}
