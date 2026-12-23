import { Module } from "@nestjs/common";
import { LossPeriodService } from "../dashboard/loss-period.service";
import { DomainModule } from "../domain";
import { ProvidersModule } from "../integrations/providers/providers.module";
import { SelfUseModule } from "../self-use/self-use.module";
import { PerformanceController } from "./performance.controller";
import { SitePerformanceScheduler } from "./site-performance.scheduler";
import { SitePerformanceService } from "./site-performance.service";

/** Measured daily performance and production alerts (ADR-0014). */
@Module({
  imports: [DomainModule, ProvidersModule, SelfUseModule],
  controllers: [PerformanceController],
  providers: [LossPeriodService, SitePerformanceService, SitePerformanceScheduler],
  exports: [LossPeriodService, SitePerformanceService]
})
export class PerformanceModule {}
