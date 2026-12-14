import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { BatteriesService } from "../domain/batteries/batteries.service";
import { SolarSystemsService } from "../domain/solar-systems/solar-systems.service";
import { RegulatoryRulesService } from "../regulation/regulatory-rules.service";
import { SiteCountryService } from "../regulation/site-country.service";
import type { AssetProfile } from "../regulation/rule-binding";
import { buildBatteryLimits, readExclusivityGroups, streamRuleError } from "./battery-roi-inputs";
import type { BatteryRoiRequestDto } from "./battery-roi.dto";

const ENGINE_TIMEOUT_MS = 8000;

const GENERIC_VALIDATION_MESSAGE = "Check the revenue streams and battery inputs.";

/**
 * Client message for an engine 422. Only the engine's own model-validator
 * messages ("Value error, …", written for users, e.g. "Stream x: valuePerKwh
 * is required for basis energy") are passed on; schema messages stay in logs.
 */
export function engineValidationMessage(body: unknown): { client: string; log: string } {
  // FastAPI returns { detail: [{ msg }] } for model validation errors.
  const detail = body && typeof body === "object" && "detail" in body ? body.detail : undefined;
  const first: unknown = Array.isArray(detail) ? detail[0] : undefined;
  const msg = first && typeof first === "object" && "msg" in first ? first.msg : undefined;
  if (typeof msg !== "string") return { client: GENERIC_VALIDATION_MESSAGE, log: "no detail" };
  const prefix = "Value error, ";
  return {
    client: msg.startsWith(prefix) ? msg.slice(prefix.length, prefix.length + 300) : GENERIC_VALIDATION_MESSAGE,
    log: msg.slice(0, 500)
  };
}

@Injectable()
export class BatteryRoiService {
  private readonly logger = new Logger(BatteryRoiService.name);

  constructor(
    private readonly batteries: BatteriesService,
    private readonly solarSystems: SolarSystemsService,
    private readonly rules: RegulatoryRulesService,
    private readonly siteCountry: SiteCountryService,
    private readonly config: ConfigService
  ) {}

  async calculate(batteryId: string, request: BatteryRoiRequestDto, requesterId: string, asOf = new Date()) {
    const battery = await this.batteries.findOne(batteryId, requesterId);
    if (battery.stateOfHealthPercent === 0) {
      throw new BadRequestException("This battery's state of health is 0%; it has no capacity to earn from.");
    }
    const streamIds = request.revenueStreams.map((s) => s.id);
    if (new Set(streamIds).size !== streamIds.length) throw new BadRequestException("Revenue stream ids must be unique");
    const groups = readExclusivityGroups(request.mutualExclusivity, streamIds);
    if (typeof groups === "string") throw new BadRequestException(groups);

    const pvKw = await this.solarSystems.totalActiveCapacityKw(battery.siteId, requesterId);
    // Segment and connection voltage are not stored yet, so rules that depend
    // on them resolve to "applicability_unknown" and never bind. Capacity is
    // the DC sum of active systems; AC connection capacity is not stored (X9).
    const asset: AssetProfile = {
      country: await this.siteCountry.resolve(battery.siteId),
      assetType: pvKw ? "pv_plus_storage" : "storage",
      capacityKw: pvKw ?? undefined,
      storageKwh: battery.nominalCapacityKwh
    };
    const codes = request.revenueStreams.flatMap((s) => (s.regulatoryRuleCode ? [s.regulatoryRuleCode.toUpperCase()] : []));
    const resolved = await this.rules.resolveForAsset(codes, asset, asOf);
    for (const stream of request.revenueStreams) {
      const code = stream.regulatoryRuleCode?.toUpperCase();
      const error = streamRuleError(stream, code ? resolved.get(code)?.rule.category : undefined);
      if (error) throw new BadRequestException(error);
    }

    const { limits, inputs } = buildBatteryLimits(battery, request);
    const enginePayload = {
      battery: limits,
      upfrontCost: request.upfrontCost ?? null,
      connectionCapex: request.connectionCapex ?? 0,
      horizonYears: request.horizonYears ?? 10,
      discountRatePercent: request.discountRatePercent ?? 0,
      revenueStreams: request.revenueStreams.map((s) => {
        const code = s.regulatoryRuleCode?.toUpperCase();
        return { ...s, regulatoryRuleCode: code ?? null, binding: code ? resolved.get(code)!.binding.binding : true };
      }),
      mutualExclusivity: groups,
      networkCharges: request.networkCharges ?? {}
    };

    const result = await this.callEngine(enginePayload);
    return {
      batteryId: battery.id,
      asOf: asOf.toISOString(),
      inputs,
      asset: { country: asset.country ?? null, assetType: asset.assetType, pvCapacityKw: asset.capacityKw ?? null },
      rules: [...resolved.values()].map(({ rule, binding }) => ({
        code: rule.code,
        jurisdiction: rule.jurisdiction,
        status: rule.status,
        effectiveDate: rule.effectiveDate,
        binding: binding.binding,
        reason: binding.reason,
        sourceUrl: rule.sourceUrl
      })),
      result
    };
  }

  private async callEngine(payload: unknown): Promise<unknown> {
    const base = this.config.get<string>("app.engineBaseUrl") ?? "http://localhost:8000";
    let response: Response;
    try {
      response = await fetch(`${base}/battery/roi/v1`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(ENGINE_TIMEOUT_MS)
      });
    } catch (error) {
      this.logger.warn(`Battery ROI engine call failed: ${error instanceof Error ? error.message : String(error)}`);
      throw new ServiceUnavailableException("Battery ROI is temporarily unavailable. Please retry.");
    }
    if (response.status === 422) {
      const message = engineValidationMessage(await response.json().catch(() => null));
      this.logger.warn(`Battery ROI engine rejected the input: ${message.log}`);
      throw new BadRequestException(message.client);
    }
    if (!response.ok) {
      this.logger.warn(`Battery ROI engine returned ${response.status}`);
      throw new ServiceUnavailableException("Battery ROI is temporarily unavailable. Please retry.");
    }
    try {
      return await response.json();
    } catch {
      throw new ServiceUnavailableException("Battery ROI returned an invalid response. Please retry.");
    }
  }
}
