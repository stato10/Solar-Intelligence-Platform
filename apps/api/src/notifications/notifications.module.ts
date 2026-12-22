import { Module } from "@nestjs/common";
import { EmailModule } from "../integrations/email/email.module";
import { PerformanceModule } from "../performance/performance.module";
import { AlertDeliveryScheduler } from "./alert-delivery.scheduler";
import { AlertDeliveryService } from "./alert-delivery.service";
import { NotificationSettingsService } from "./notification-settings.service";
import { NotificationsController } from "./notifications.controller";

/** Alerts outside the app (ADR-0015). */
@Module({
  imports: [EmailModule, PerformanceModule],
  controllers: [NotificationsController],
  providers: [NotificationSettingsService, AlertDeliveryService, AlertDeliveryScheduler]
})
export class NotificationsModule {}
