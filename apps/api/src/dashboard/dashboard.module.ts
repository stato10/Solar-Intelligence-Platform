import { Module } from "@nestjs/common";
import { DomainModule } from "../domain";
import { EngineModule } from "../integrations/engine/engine.module";
import { DataIngestionModule } from "../data-ingestion/data-ingestion.module";
import { IntelligenceModule } from "../intelligence";
import { ProvidersModule } from "../integrations/providers/providers.module";
import { TelemetryModule } from "../telemetry/telemetry.module";
import { DashboardController } from "./dashboard.controller";
import { DashboardDemoSeedService } from "./dashboard-demo-seed.service";
import { DashboardQueryService } from "./dashboard-query.service";
import { DashboardService } from "./dashboard.service";
import { LossPeriodService } from "./loss-period.service";

@Module({
  imports: [EngineModule, DomainModule, DataIngestionModule, IntelligenceModule, TelemetryModule, ProvidersModule],
  controllers: [DashboardController],
  providers: [DashboardService, DashboardDemoSeedService, DashboardQueryService, LossPeriodService]
})
export class DashboardModule {}
