import { Module } from "@nestjs/common";
import { PerformanceModule } from "../performance/performance.module";
import { AlertDeliveryScheduler } from "./alert-delivery.scheduler";
import { AlertDeliveryService } from "./alert-delivery.service";
import { EMAIL_SENDER } from "./email/email-sender.interface";
import { SmtpEmailSender } from "./email/smtp-email-sender";
import { NotificationSettingsService } from "./notification-settings.service";
import { NotificationsController } from "./notifications.controller";

/** Alerts outside the app (ADR-0015). */
@Module({
  imports: [PerformanceModule],
  controllers: [NotificationsController],
  providers: [
    { provide: EMAIL_SENDER, useClass: SmtpEmailSender },
    NotificationSettingsService,
    AlertDeliveryService,
    AlertDeliveryScheduler
  ]
})
export class NotificationsModule {}
