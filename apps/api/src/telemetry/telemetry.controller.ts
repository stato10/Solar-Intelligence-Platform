import { Body, Controller, Delete, Get, Param, Post, Query, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { CurrentUser } from "../auth/current-user.decorator";
import { JwtAuthGuard, type RequestUser } from "../auth/guards/jwt-auth.guard";
import { AppThrottlerGuard, PAID_API_THROTTLE } from "../common/throttling";
import { CreateConnectionDto } from "./dto/create-connection.dto";
import { TelemetryService } from "./telemetry.service";

function envelope<T>(data: T) {
  return { success: true, data };
}

@UseGuards(JwtAuthGuard)
@Controller("telemetry")
export class TelemetryController {
  constructor(private readonly telemetryService: TelemetryService) {}

  // Both call the vendor API, which has a daily request quota per site.
  @UseGuards(AppThrottlerGuard)
  @Throttle(PAID_API_THROTTLE)
  @Post("connections")
  async createConnection(@CurrentUser() user: RequestUser, @Body() payload: CreateConnectionDto) {
    return envelope(await this.telemetryService.createConnection(payload, user.sub));
  }

  @Get("connections/:siteId")
  async getConnection(@CurrentUser() user: RequestUser, @Param("siteId") siteId: string) {
    return envelope(await this.telemetryService.getConnection(siteId, user.sub));
  }

  @Delete("connections/:siteId")
  async deleteConnection(@CurrentUser() user: RequestUser, @Param("siteId") siteId: string) {
    await this.telemetryService.deleteConnection(siteId, user.sub);
    return envelope({ deleted: true });
  }

  @UseGuards(AppThrottlerGuard)
  @Throttle(PAID_API_THROTTLE)
  @Post("connections/:siteId/sync")
  async syncSite(@CurrentUser() user: RequestUser, @Param("siteId") siteId: string) {
    return envelope(await this.telemetryService.syncSite(siteId, user.sub));
  }

  @Get("sites/:siteId/readings")
  async getReadings(
    @CurrentUser() user: RequestUser,
    @Param("siteId") siteId: string,
    @Query("hours") hours?: string
  ) {
    const parsed = hours ? Number.parseInt(hours, 10) : 24;
    return envelope(
      await this.telemetryService.getReadings(
        siteId,
        user.sub,
        Number.isFinite(parsed) ? parsed : 24
      )
    );
  }
}
