import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../../auth/current-user.decorator";
import { JwtAuthGuard, type RequestUser } from "../../auth/guards/jwt-auth.guard";
import { CreateSiteDto } from "./dto/create-site.dto";
import { SitesListQueryDto } from "./dto/sites-list-query.dto";
import { UpdateSiteDto } from "./dto/update-site.dto";
import { SitesService } from "./sites.service";

@UseGuards(JwtAuthGuard)
@Controller("sites")
export class SitesController {
  constructor(private readonly sitesService: SitesService) {}

  @Get()
  async findAll(@CurrentUser() user: RequestUser, @Query() query: SitesListQueryDto) {
    // Force filtering by the authenticated user
    query.userId = user.sub;
    const result = await this.sitesService.findAll(query);
    return {
      success: true,
      data: result.items,
      meta: {
        pagination: result.pagination
      }
    };
  }

  @Post()
  async create(@CurrentUser() user: RequestUser, @Body() payload: CreateSiteDto) {
    return {
      success: true,
      // Ownership always comes from the authenticated user — never from the body.
      data: await this.sitesService.create({ ...payload, userId: user.sub }),
    };
  }

  @Get(":id")
  async findOne(@CurrentUser() user: RequestUser, @Param("id") id: string) {
    return {
      success: true,
      data: await this.sitesService.findOne(id, user.sub),
    };
  }

  @Patch(":id")
  async update(@CurrentUser() user: RequestUser, @Param("id") id: string, @Body() payload: UpdateSiteDto) {
    return {
      success: true,
      data: await this.sitesService.update(id, payload, user.sub),
    };
  }
}
