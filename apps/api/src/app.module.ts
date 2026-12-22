import { MiddlewareConsumer, Module, NestModule } from "@nestjs/common";
import { APP_FILTER, APP_INTERCEPTOR } from "@nestjs/core";
import { ScheduleModule } from "@nestjs/schedule";
import { ThrottlerModule } from "@nestjs/throttler";
import { AllExceptionsFilter } from "./common/all-exceptions.filter";
import { ResponseMetaInterceptor } from "./common/response-meta.interceptor";
import { THROTTLER_OPTIONS } from "./common/throttling";
import { AiModule } from "./ai/ai.module";
import { AppController } from "./app.controller";
import { AppService } from "./app.service";
import { AuthModule } from "./auth/auth.module";
import { ConfigModule } from "./config";
import { DashboardModule } from "./dashboard/dashboard.module";
import { DomainModule } from "./domain";
import { IntegrationsModule } from "./integrations";
import { RequestLoggingMiddleware } from "./observability/request-logging.middleware";
import { PrismaModule } from "./prisma/prisma.module";

import { LeadsModule } from "./leads/leads.module";
import { MarketplaceModule } from "./marketplace/marketplace.module";
import { ProvidersModule } from "./providers/providers.module";
import { ProductsModule } from "./products/products.module";

import { DataIngestionModule } from "./data-ingestion/data-ingestion.module";
import { TelemetryModule } from "./telemetry/telemetry.module";
import { UpgradesModule } from "./upgrades/upgrades.module";
import { RegulationModule } from "./regulation/regulation.module";
import { PerformanceModule } from "./performance/performance.module";
import { NotificationsModule } from "./notifications/notifications.module";
import { BatteryRoiModule } from "./battery-roi/battery-roi.module";

@Module({
  imports: [ScheduleModule.forRoot(), ThrottlerModule.forRoot(THROTTLER_OPTIONS), ConfigModule, PrismaModule, AuthModule, IntegrationsModule, DomainModule, DashboardModule, AiModule, LeadsModule, MarketplaceModule, ProvidersModule, ProductsModule, DataIngestionModule, TelemetryModule, UpgradesModule, RegulationModule, BatteryRoiModule, PerformanceModule, NotificationsModule],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: ResponseMetaInterceptor }
  ]
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestLoggingMiddleware).forRoutes("*");
  }
}
