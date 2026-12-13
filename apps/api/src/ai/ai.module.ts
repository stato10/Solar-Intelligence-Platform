import { Module } from "@nestjs/common";
import { AiController } from "./ai.controller";
import { AiService } from "./ai.service";
import { OpenAiChatClient } from "./openai-chat.client";
import { AiInsightsFallbackService } from "./fallback/ai-insights-fallback.service";

@Module({
  controllers: [AiController],
  providers: [AiService, AiInsightsFallbackService, OpenAiChatClient]
})
export class AiModule {}
