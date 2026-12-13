import { PageOf, PageWindow } from "../../common/pagination";
import { CreateSiteDto } from "../dto/create-site.dto";
import { UpdateSiteDto } from "../dto/update-site.dto";
import { SiteEntity } from "../entities/site.entity";

export const SITES_REPOSITORY = Symbol("SITES_REPOSITORY");

export interface SitesListFilter {
  userId?: string;
  /** Case-insensitive match on site name or address. */
  search?: string;
}

export interface SitesRepository {
  findPage(filter: SitesListFilter, window: PageWindow): Promise<PageOf<SiteEntity>>;
  findById(id: string): Promise<SiteEntity | null>;
  create(payload: CreateSiteDto & { userId: string }): Promise<SiteEntity>;
  update(id: string, payload: UpdateSiteDto): Promise<SiteEntity>;
}
