import { Body, Controller, Headers, Post, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { AppThrottlerGuard, PAID_API_THROTTLE } from "../common/throttling";
import { AiService } from "./ai.service";

@UseGuards(JwtAuthGuard, AppThrottlerGuard)
@Throttle(PAID_API_THROTTLE)
@Controller("ai")
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Post("insights")
  async generateInsights(
    @Body() payload: unknown,
    @Headers("x-correlation-id") correlationId?: string
  ) {
    const data = await this.aiService.generateInsights(payload);
    return {
      success: true,
      data,
      meta: {
        timestamp: new Date().toISOString(),
        version: "v1",
        correlationId: correlationId ?? null
      }
    };
  }

  @Post("insights/v3")
  async generateInsightsV3(
    @Body() payload: unknown,
    @Headers("x-correlation-id") correlationId?: string
  ) {
    const data = await this.aiService.generateInsightsV3(payload);
    return {
      success: true,
      data,
      meta: {
        timestamp: new Date().toISOString(),
        version: "v3",
        correlationId: correlationId ?? null
      }
    };
  }
}
