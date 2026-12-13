import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../../auth/current-user.decorator";
import { JwtAuthGuard, type RequestUser } from "../../auth/guards/jwt-auth.guard";
import { BatteriesService } from "./batteries.service";
import { BatteriesListQueryDto } from "./dto/batteries-list-query.dto";
import { CreateBatteryDto } from "./dto/create-battery.dto";
import { UpdateBatteryDto } from "./dto/update-battery.dto";

/** Battery assets with Battery Passport data (ADR-0009). Owner-only via the site. */
@UseGuards(JwtAuthGuard)
@Controller("batteries")
export class BatteriesController {
  constructor(private readonly batteriesService: BatteriesService) {}

  @Get()
  async findAll(@CurrentUser() user: RequestUser, @Query() query: BatteriesListQueryDto) {
    const result = await this.batteriesService.findAll(query, user.sub);
    return { success: true, data: result.items, meta: { pagination: result.pagination } };
  }

  @Post()
  async create(@CurrentUser() user: RequestUser, @Body() payload: CreateBatteryDto) {
    return { success: true, data: await this.batteriesService.create(payload, user.sub) };
  }

  @Get(":id")
  async findOne(@CurrentUser() user: RequestUser, @Param("id", ParseUUIDPipe) id: string) {
    return { success: true, data: await this.batteriesService.findOne(id, user.sub) };
  }

  @Patch(":id")
  async update(
    @CurrentUser() user: RequestUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() payload: UpdateBatteryDto
  ) {
    return { success: true, data: await this.batteriesService.update(id, payload, user.sub) };
  }

  @Delete(":id")
  @HttpCode(200)
  async remove(@CurrentUser() user: RequestUser, @Param("id", ParseUUIDPipe) id: string) {
    await this.batteriesService.remove(id, user.sub);
    return { success: true, data: { id } };
  }
}
