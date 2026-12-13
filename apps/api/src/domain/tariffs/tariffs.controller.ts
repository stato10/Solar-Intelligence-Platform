import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../../auth/current-user.decorator";
import { JwtAuthGuard, type RequestUser } from "../../auth/guards/jwt-auth.guard";
import { CreateTariffDto } from "./dto/create-tariff.dto";
import { TariffsListQueryDto } from "./dto/tariffs-list-query.dto";
import { UpdateTariffDto } from "./dto/update-tariff.dto";
import { TariffsService } from "./tariffs.service";

@UseGuards(JwtAuthGuard)
@Controller("tariffs")
export class TariffsController {
  constructor(private readonly tariffsService: TariffsService) {}

  @Get()
  async findAll(@CurrentUser() user: RequestUser, @Query() query: TariffsListQueryDto) {
    const result = await this.tariffsService.findAll(query, user.sub);
    return {
      success: true,
      data: result.items,
      meta: {
        pagination: result.pagination
      }
    };
  }

  @Post()
  async create(@CurrentUser() user: RequestUser, @Body() payload: CreateTariffDto) {
    return {
      success: true,
      data: await this.tariffsService.create(payload, user.sub),
    };
  }

  @Get(":id")
  async findOne(@CurrentUser() user: RequestUser, @Param("id") id: string) {
    return {
      success: true,
      data: await this.tariffsService.findOne(id, user.sub),
    };
  }

  @Patch(":id")
  async update(@CurrentUser() user: RequestUser, @Param("id") id: string, @Body() payload: UpdateTariffDto) {
    return {
      success: true,
      data: await this.tariffsService.update(id, payload, user.sub),
    };
  }
}
