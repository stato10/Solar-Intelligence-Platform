import type { ProvenanceMap } from "../../../common/provenance";
import type { PageOf, PageWindow } from "../../common/pagination";
import type { BatteryEntity, BatteryValues } from "../entities/battery.entity";

export const BATTERIES_REPOSITORY = Symbol("BATTERIES_REPOSITORY");

export interface BatteriesListFilter {
  siteId?: string;
  /** Only batteries whose site belongs to this user. */
  ownerUserId: string;
}

/** A full set of values to write. Dates are Date objects here. */
export type BatteryWrite = Omit<BatteryValues, "manufacturedAt" | "installedAt" | "stateOfHealthMeasuredAt"> & {
  manufacturedAt: Date | null;
  installedAt: Date | null;
  stateOfHealthMeasuredAt: Date | null;
  provenance: ProvenanceMap;
};

export interface BatteriesRepository {
  findPage(filter: BatteriesListFilter, window: PageWindow): Promise<PageOf<BatteryEntity>>;
  findById(id: string): Promise<BatteryEntity | null>;
  create(siteId: string, values: BatteryWrite): Promise<BatteryEntity>;
  /** Null when the row no longer exists. */
  update(id: string, values: BatteryWrite): Promise<BatteryEntity | null>;
  /** False when the row no longer exists. */
  delete(id: string): Promise<boolean>;
}
