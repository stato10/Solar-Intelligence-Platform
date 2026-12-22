import { Controller, Get, Param, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../auth/current-user.decorator";
import { JwtAuthGuard, type RequestUser } from "../auth/guards/jwt-auth.guard";
import { SitePerformanceService } from "./site-performance.service";

@UseGuards(JwtAuthGuard)
@Controller("performance")
export class PerformanceController {
  constructor(private readonly performance: SitePerformanceService) {}

  @Get("sites/:siteId/alert")
  async getAlert(@CurrentUser() user: RequestUser, @Param("siteId") siteId: string) {
    return { success: true, data: await this.performance.getMonitoring(siteId, user.sub) };
  }
}
