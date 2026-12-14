import { Controller, Get, Param, Query, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { RegulatoryRulesQueryDto } from "./dto/regulatory-rules-query.dto";
import { RegulatoryRulesService } from "./regulatory-rules.service";

/** Read-only reference data. Not per-resource, but kept behind auth. */
@UseGuards(JwtAuthGuard)
@Controller("regulatory-rules")
export class RegulatoryRulesController {
  constructor(private readonly rules: RegulatoryRulesService) {}

  @Get()
  async findAll(@Query() query: RegulatoryRulesQueryDto) {
    const result = await this.rules.findAll(query);
    return { success: true, data: result.items, meta: { pagination: result.pagination } };
  }

  @Get(":code")
  async findOne(@Param("code") code: string) {
    return { success: true, data: await this.rules.findByCode(code.slice(0, 64).toUpperCase()) };
  }
}
