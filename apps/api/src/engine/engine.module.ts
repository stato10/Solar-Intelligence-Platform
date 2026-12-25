import { Module } from "@nestjs/common";
import { LossEngine } from "./loss.engine";
import { RecommendationEngine } from "./recommendation.engine";

@Module({
  providers: [
    LossEngine,
    RecommendationEngine
  ],
  exports: [
    LossEngine,
    RecommendationEngine
  ]
})
export class EngineModule {}
