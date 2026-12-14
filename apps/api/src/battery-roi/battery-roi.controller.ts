import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { CurrentUser } from "../auth/current-user.decorator";
import { JwtAuthGuard, type RequestUser } from "../auth/guards/jwt-auth.guard";
import { AppThrottlerGuard, ENGINE_COMPUTE_THROTTLE } from "../common/throttling";
import { BatteryRoiRequestDto } from "./battery-roi.dto";
import { BatteryRoiService } from "./battery-roi.service";

/** Battery ROI with revenue stacking (ADR-0009). Battery and rules are loaded on the server. */
@UseGuards(JwtAuthGuard, AppThrottlerGuard)
@Throttle(ENGINE_COMPUTE_THROTTLE)
@Controller("batteries")
export class BatteryRoiController {
  constructor(private readonly roi: BatteryRoiService) {}

  @Post(":id/roi")
  @HttpCode(200)
  async calculate(
    @CurrentUser() user: RequestUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() payload: BatteryRoiRequestDto
  ) {
    return { success: true, data: await this.roi.calculate(id, payload, user.sub) };
  }
}
