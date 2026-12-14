import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { resolvePageWindow, toPaginatedResult } from "../common/pagination";
import { SitesService } from "../sites/sites.service";
import { applyBatteryChanges, BatteryValidationError, type BatteryPatch } from "./battery-values";
import { BatteriesListQueryDto } from "./dto/batteries-list-query.dto";
import { CreateBatteryDto } from "./dto/create-battery.dto";
import { UpdateBatteryDto } from "./dto/update-battery.dto";
import type { BatteryEntity } from "./entities/battery.entity";
import { BATTERIES_REPOSITORY, type BatteriesRepository } from "./repositories/batteries.repository";

@Injectable()
export class BatteriesService {
  constructor(
    private readonly sitesService: SitesService,
    @Inject(BATTERIES_REPOSITORY) private readonly repository: BatteriesRepository
  ) {}

  async findAll(query: BatteriesListQueryDto, requesterId: string) {
    if (query.siteId) {
      // 404 for a site the caller does not own, instead of an empty page.
      await this.sitesService.findOne(query.siteId, requesterId);
    }
    const window = resolvePageWindow(query);
    const page = await this.repository.findPage({ siteId: query.siteId, ownerUserId: requesterId }, window);
    return toPaginatedResult(page, window);
  }

  /** The battery, if it exists and its site belongs to the caller; 404 otherwise. */
  async findOne(id: string, requesterId: string): Promise<BatteryEntity> {
    const battery = await this.repository.findById(id);
    if (battery) {
      try {
        await this.sitesService.findOne(battery.siteId, requesterId);
        return battery;
      } catch (error) {
        if (!(error instanceof NotFoundException)) throw error;
      }
    }
    throw new NotFoundException(`Battery ${id} not found`);
  }

  async create(payload: CreateBatteryDto, requesterId: string, now = new Date()) {
    await this.sitesService.findOne(payload.siteId, requesterId);
    const { siteId, ...patch } = payload;
    return this.repository.create(siteId, this.apply(null, patch, now));
  }

  async update(id: string, payload: UpdateBatteryDto, requesterId: string, now = new Date()) {
    const existing = await this.findOne(id, requesterId);
    const updated = await this.repository.update(id, this.apply(existing, payload, now));
    // Deleted by a concurrent request between the read and the write.
    if (!updated) throw new NotFoundException(`Battery ${id} not found`);
    return updated;
  }

  async remove(id: string, requesterId: string) {
    await this.findOne(id, requesterId);
    if (!(await this.repository.delete(id))) throw new NotFoundException(`Battery ${id} not found`);
  }

  private apply(existing: BatteryEntity | null, patch: BatteryPatch, now: Date) {
    try {
      return applyBatteryChanges(existing, patch, now);
    } catch (error) {
      if (error instanceof BatteryValidationError) throw new BadRequestException(error.message);
      throw error;
    }
  }
}
