import { BadRequestException, Injectable, InternalServerErrorException, Logger } from "@nestjs/common";
import { OpenAiChatClient } from "./openai-chat.client";
import { mapAggregateToAiInsightInput } from "./aggregate-to-ai-input.mapper";
import { AiInsightsFallbackService } from "./fallback/ai-insights-fallback.service";
import {
  AiInsightContractOutput,
  CanonicalAggregateAiSource,
  isCanonicalAggregateAiSource,
  isValidAiInsightOutput
} from "./contracts/ai-insight-v2";
import { mapRequestToAiInsightInputV3 } from "./aggregate-to-ai-input-v3.mapper";
import {
  AiInsightContractOutputV3,
  CanonicalAiInsightRequestV3,
  isCanonicalAiInsightRequestV3,
  isValidAiInsightOutputV3
} from "./contracts/ai-insight-v3";

const SYSTEM_PROMPT_V2 = `You are an expert solar energy advisor. Your output MUST strictly match the ai-insight-v2 contract.
Output ONLY valid JSON. No extra fields. Only use the provided sourceRefs.
Do not hallucinate values. Do not calculate math.
Respond with the exact AiInsightContractOutput JSON structure.`;

const SYSTEM_PROMPT_V3 = `You are an expert solar energy advisor. Your output MUST strictly match the ai-insight-v3 contract.
Output ONLY valid JSON. No extra fields. Only use the provided sourceRefs.
Do not hallucinate values. Do not calculate math.

Your energyDecisions MUST separate advice between:
1. "Available now" (requiresPurchase: false) - behavioral changes without buying anything.
2. "Upgrade-dependent" (requiresPurchase: true) - smart upgrades worth considering.

Make sure you answer these 5 core questions explicitly within the energy decisions:
1. Is it better to consume or sell? (topic: self-consumption-vs-export)
2. Is a battery worth it? (topic: battery-worthiness)
3. Will mid-day EV charging pay off? (topic: ev-charging)
4. Will a Smart Boiler/Switcher pay off? (topic: boiler-automation)
5. What can I improve without buying anything? (topic: load-shifting/behavior)

Always classify decisions into 3 layers: Current State, Improve without purchase, Improve with purchase.
Respond with the exact AiInsightContractOutputV3 JSON structure.`;

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(
    private readonly fallbackService: AiInsightsFallbackService,
    private readonly openAi: OpenAiChatClient
  ) {}

  async generateInsights(payload: unknown): Promise<AiInsightContractOutput> {
    if (!isCanonicalAggregateAiSource(payload)) {
      throw new BadRequestException(
        "Invalid canonical aggregate payload for ai-insight-v2 generation."
      );
    }

    const aggregatePayload: CanonicalAggregateAiSource = payload;
    const input = mapAggregateToAiInsightInput(aggregatePayload);

    let result: AiInsightContractOutput;

    if (!this.openAi.isConfigured()) {
      this.logger.log("ai.insights.fallback: OPENAI_API_KEY missing, using deterministic fallback.");
      result = this.fallbackService.generate(input);
    } else {
      this.logger.log("ai.insights.openai: Calling OpenAI provider.");
      try {
        result = (await this.openAi.completeJson(SYSTEM_PROMPT_V2, input)) as typeof result;
      } catch (error) {
        this.logger.error("ai.insights.openai_invalid_output", (error as Error).message);
        this.logger.log("ai.insights.fallback: Falling back to deterministic generator due to OpenAI failure.");
        result = this.fallbackService.generate(input);
      }
    }

    // AI Stabilization Gate:
    // If OpenAI output is malformed, degrade safely to deterministic fallback
    // instead of returning HTTP 500 to the user flow.
    if (!isValidAiInsightOutput(result)) {
      this.logger.error(
        JSON.stringify({
          event: "ai.insights.output_validation_failed",
          siteId: aggregatePayload.siteId,
          generatedAt: aggregatePayload.generatedAt,
          message: "OpenAI output did not satisfy ai-insight-v2 contract. Falling back."
        })
      );
      result = this.fallbackService.generate(input);
      if (!isValidAiInsightOutput(result)) {
        throw new InternalServerErrorException(
          "AI insight output did not meet contract requirements."
        );
      }
    }

    return result;
  }

  async generateInsightsV3(payload: unknown): Promise<AiInsightContractOutputV3> {
    if (!isCanonicalAiInsightRequestV3(payload)) {
      throw new BadRequestException(
        "Invalid canonical payload for ai-insight-v3 generation."
      );
    }

    const requestPayload: CanonicalAiInsightRequestV3 = payload;
    const input = mapRequestToAiInsightInputV3(requestPayload);

    let result: AiInsightContractOutputV3;

    if (!this.openAi.isConfigured()) {
      this.logger.log("ai.insights.fallback.v3: OPENAI_API_KEY missing, using deterministic fallback.");
      result = this.fallbackService.generateV3(input);
    } else {
      this.logger.log("ai.insights.openai.v3: Calling OpenAI provider.");
      try {
        result = (await this.openAi.completeJson(SYSTEM_PROMPT_V3, input)) as typeof result;
      } catch (error) {
        this.logger.error("ai.insights.openai_invalid_output.v3", (error as Error).message);
        this.logger.log("ai.insights.fallback.v3: Falling back to deterministic generator due to OpenAI failure.");
        result = this.fallbackService.generateV3(input);
      }
    }

    // AI Stabilization Gate:
    // If OpenAI output is malformed, degrade safely to deterministic fallback
    // instead of returning HTTP 500 to the user flow.
    if (!isValidAiInsightOutputV3(result)) {
      this.logger.error(
        JSON.stringify({
          event: "ai.insights.output_validation_failed.v3",
          siteId: requestPayload.aggregate.siteId,
          generatedAt: requestPayload.aggregate.generatedAt,
          message: "OpenAI output did not satisfy ai-insight-v3 contract. Falling back."
        })
      );
      result = this.fallbackService.generateV3(input);
      if (!isValidAiInsightOutputV3(result)) {
        throw new InternalServerErrorException(
          "AI insight output did not meet v3 contract requirements."
        );
      }
    }

    return result;
  }
}
