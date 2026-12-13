import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../../auth/current-user.decorator";
import { JwtAuthGuard, type RequestUser } from "../../auth/guards/jwt-auth.guard";
import { CreateSolarSystemDto } from "./dto/create-solar-system.dto";
import { SolarSystemsListQueryDto } from "./dto/solar-systems-list-query.dto";
import { UpdateSolarSystemDto } from "./dto/update-solar-system.dto";
import { SolarSystemsService } from "./solar-systems.service";

@UseGuards(JwtAuthGuard)
@Controller("solar-systems")
export class SolarSystemsController {
  constructor(private readonly solarSystemsService: SolarSystemsService) {}

  @Get()
  async findAll(@CurrentUser() user: RequestUser, @Query() query: SolarSystemsListQueryDto) {
    const result = await this.solarSystemsService.findAll(query, user.sub);
    return {
      success: true,
      data: result.items,
      meta: {
        pagination: result.pagination
      }
    };
  }

  @Post()
  async create(@CurrentUser() user: RequestUser, @Body() payload: CreateSolarSystemDto) {
    return {
      success: true,
      data: await this.solarSystemsService.create(payload, user.sub),
    };
  }

  @Get(":id")
  async findOne(@CurrentUser() user: RequestUser, @Param("id") id: string) {
    return {
      success: true,
      data: await this.solarSystemsService.findOne(id, user.sub),
    };
  }

  @Patch(":id")
  async update(@CurrentUser() user: RequestUser, @Param("id") id: string, @Body() payload: UpdateSolarSystemDto) {
    return {
      success: true,
      data: await this.solarSystemsService.update(id, payload, user.sub),
    };
  }
}
