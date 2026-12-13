import { BadRequestException, Body, Controller, Module, Post, ServiceUnavailableException, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { AppThrottlerGuard, ENGINE_COMPUTE_THROTTLE } from "../common/throttling";
import { ConfigService } from "@nestjs/config";
import { CompareUpgradesDto } from "./compare-upgrades.dto";
import { HourlyBatteryDto } from "./hourly-battery.dto";

@Controller("upgrades")
@UseGuards(AppThrottlerGuard)
@Throttle(ENGINE_COMPUTE_THROTTLE)
export class UpgradesController {
  constructor(private readonly config: ConfigService) {}

  @Post("hourly")
  async hourly(@Body() payload: HourlyBatteryDto) {
    const base = this.config.get<string>("app.engineBaseUrl") ?? "http://localhost:8000";
    let response: Response;
    try {
      response = await fetch(`${base}/upgrades/hourly`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload), signal: AbortSignal.timeout(8000),
      });
    } catch { throw new ServiceUnavailableException("Hourly comparison is unavailable. Please retry."); }
    if (response.status === 422) {
      const body: unknown = await response.json().catch(() => null);
      const detail = body && typeof body === "object" && "detail" in body && typeof body.detail === "string" ? body.detail : "Check hourly data and battery inputs.";
      throw new BadRequestException(detail);
    }
    if (!response.ok) throw new ServiceUnavailableException("Hourly comparison is unavailable.");
    return { success: true, data: await response.json() };
  }

  // Public, stateless arithmetic only. No stored site data, credentials, or AI calls.
  @Post("compare")
  async compare(@Body() payload: CompareUpgradesDto) {
    const base = this.config.get<string>("app.engineBaseUrl") ?? "http://localhost:8000";
    let response: Response;
    try {
      response = await fetch(`${base}/upgrades/compare`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload), signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new ServiceUnavailableException("Comparison is temporarily unavailable. Your inputs have been kept; please retry.");
    }
    if (response.status === 422) {
      const body: unknown = await response.json().catch(() => null);
      const detail = body && typeof body === "object" && "detail" in body && typeof body.detail === "string"
        ? body.detail
        : "Check your inputs: solar used at home must not exceed total annual home consumption.";
      throw new BadRequestException(detail);
    }
    if (!response.ok) throw new ServiceUnavailableException("Comparison is temporarily unavailable. Please retry.");
    try {
      const data: unknown = await response.json();
      return { success: true, data };
    } catch {
      throw new ServiceUnavailableException("Comparison returned an invalid response. Please retry.");
    }
  }
}

@Module({ controllers: [UpgradesController] })
export class UpgradesModule {}
