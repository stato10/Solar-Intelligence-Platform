import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { resolvePageWindow, toPaginatedResult } from "../common/pagination";
import { SitesService } from "../sites/sites.service";
import { CreateSolarSystemDto } from "./dto/create-solar-system.dto";
import { SolarSystemsListQueryDto } from "./dto/solar-systems-list-query.dto";
import { UpdateSolarSystemDto } from "./dto/update-solar-system.dto";
import {
  SOLAR_SYSTEMS_REPOSITORY,
  SolarSystemsRepository
} from "./repositories/solar-systems.repository";

@Injectable()
export class SolarSystemsService {
  constructor(
    private readonly sitesService: SitesService,
    @Inject(SOLAR_SYSTEMS_REPOSITORY)
    private readonly systemsRepository: SolarSystemsRepository
  ) {}

  async findAll(query: SolarSystemsListQueryDto, requesterId?: string) {
    if (requesterId !== undefined && query.siteId) {
      // 404 for a site the caller does not own, instead of an empty page.
      await this.sitesService.findOne(query.siteId, requesterId);
    }
    const window = resolvePageWindow(query);
    const page = await this.systemsRepository.findPage(
      { siteId: query.siteId, ownerUserId: requesterId },
      window
    );
    return toPaginatedResult(page, window);
  }

  /** Installed DC capacity of the site's active systems (kW), or null if none. */
  async totalActiveCapacityKw(siteId: string, requesterId: string): Promise<number | null> {
    await this.sitesService.findOne(siteId, requesterId);
    return this.systemsRepository.sumActiveCapacityKw(siteId);
  }

  async create(payload: CreateSolarSystemDto, requesterId?: string) {
    await this.sitesService.findOne(payload.siteId, requesterId);
    const existing = await this.systemsRepository.findBySiteId(payload.siteId);
    if (existing) {
      throw new ConflictException(
        `Solar system already exists for site ${payload.siteId}`
      );
    }
    return this.systemsRepository.create(payload);
  }

  async findOne(id: string, requesterId?: string) {
    const system = await this.systemsRepository.findById(id);
    if (!system) {
      throw new NotFoundException(`Solar system ${id} not found`);
    }
    if (requesterId !== undefined) {
      await this.sitesService.findOne(system.siteId, requesterId);
    }
    return system;
  }

  async update(id: string, payload: UpdateSolarSystemDto, requesterId?: string) {
    await this.findOne(id, requesterId);
    if (payload.siteId !== undefined) {
      await this.sitesService.findOne(payload.siteId, requesterId);
      const existingForSite = await this.systemsRepository.findBySiteId(
        payload.siteId
      );
      if (existingForSite && existingForSite.id !== id) {
        throw new ConflictException(
          `Solar system already exists for site ${payload.siteId}`
        );
      }
    }
    return this.systemsRepository.update(id, payload);
  }
}
