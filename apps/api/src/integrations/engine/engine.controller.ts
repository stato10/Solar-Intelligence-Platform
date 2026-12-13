import { Body, Controller, Get, Headers, Post, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard";
import { EngineClientService } from "./engine-client.service";
import { EngineCalculateV1RequestDto } from "./dto/engine-calculate-v1.dto";

/**
 * Diagnostic proxy to the calculation engine. Authenticated so the internal
 * engine is not exposed to anonymous callers.
 */
@UseGuards(JwtAuthGuard)
@Controller("integrations/engine")
export class EngineController {
  constructor(private readonly engineClientService: EngineClientService) {}

  @Get("health")
  async engineHealth() {
    const data = await this.engineClientService.checkHealth();
    return {
      success: true,
      data,
      meta: {
        timestamp: new Date().toISOString(),
        version: "v1"
      }
    };
  }

  @Post("calculate/v1")
  async calculateV1(
    @Body() payload: EngineCalculateV1RequestDto,
    @Headers("x-correlation-id") correlationId?: string
  ) {
    const data = await this.engineClientService.calculateV1(payload, { correlationId });
    return {
      success: true,
      data,
      meta: {
        timestamp: new Date().toISOString(),
        version: "v1"
      }
    };
  }
}
