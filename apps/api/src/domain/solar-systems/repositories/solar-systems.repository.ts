import { PageOf, PageWindow } from "../../common/pagination";
import { CreateSolarSystemDto } from "../dto/create-solar-system.dto";
import { UpdateSolarSystemDto } from "../dto/update-solar-system.dto";
import { SolarSystemEntity } from "../entities/solar-system.entity";

export const SOLAR_SYSTEMS_REPOSITORY = Symbol("SOLAR_SYSTEMS_REPOSITORY");

export interface SolarSystemsListFilter {
  siteId?: string;
  /** Only rows whose site belongs to this user. */
  ownerUserId?: string;
}

export interface SolarSystemsRepository {
  findPage(filter: SolarSystemsListFilter, window: PageWindow): Promise<PageOf<SolarSystemEntity>>;
  findById(id: string): Promise<SolarSystemEntity | null>;
  findBySiteId(siteId: string): Promise<SolarSystemEntity | null>;
  /** Sum of systemSizeKw over the site's active systems; null when it has none. */
  sumActiveCapacityKw(siteId: string): Promise<number | null>;
  create(payload: CreateSolarSystemDto): Promise<SolarSystemEntity>;
  update(id: string, payload: UpdateSolarSystemDto): Promise<SolarSystemEntity>;
}
