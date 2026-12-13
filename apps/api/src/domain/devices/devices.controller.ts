import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../../auth/current-user.decorator";
import { JwtAuthGuard, type RequestUser } from "../../auth/guards/jwt-auth.guard";
import { CreateDeviceProfileDto } from "./dto/create-device-profile.dto";
import { DevicesListQueryDto } from "./dto/devices-list-query.dto";
import { UpdateDeviceProfileDto } from "./dto/update-device-profile.dto";
import { DevicesService } from "./devices.service";

@UseGuards(JwtAuthGuard)
@Controller("devices")
export class DevicesController {
  constructor(private readonly devicesService: DevicesService) {}

  @Get()
  async findAll(@CurrentUser() user: RequestUser, @Query() query: DevicesListQueryDto) {
    const result = await this.devicesService.findAll(query, user.sub);
    return {
      success: true,
      data: result.items,
      meta: {
        pagination: result.pagination
      }
    };
  }

  @Post()
  async create(@CurrentUser() user: RequestUser, @Body() payload: CreateDeviceProfileDto) {
    return {
      success: true,
      data: await this.devicesService.create(payload, user.sub),
    };
  }

  @Get(":id")
  async findOne(@CurrentUser() user: RequestUser, @Param("id") id: string) {
    return {
      success: true,
      data: await this.devicesService.findOne(id, user.sub),
    };
  }

  @Patch(":id")
  async update(@CurrentUser() user: RequestUser, @Param("id") id: string, @Body() payload: UpdateDeviceProfileDto) {
    return {
      success: true,
      data: await this.devicesService.update(id, payload, user.sub),
    };
  }
}
