import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { describeError } from "../common/describe-error";
import { AlertDeliveryService } from "./alert-delivery.service";

/** Five minutes after each production check (SitePerformanceScheduler). */
@Injectable()
export class AlertDeliveryScheduler {
  private readonly logger = new Logger(AlertDeliveryScheduler.name);
  private running = false;

  constructor(private readonly deliveries: AlertDeliveryService) {}

  @Cron("0 10-59/15 * * * *")
  async deliver(): Promise<void> {
    if (this.running) return; // skip overlapping runs
    this.running = true;
    try {
      const sent = await this.deliveries.deliverOpenAlerts();
      if (sent > 0) this.logger.log(`Sent ${sent} alert email(s)`);
    } catch (error) {
      this.logger.warn(`Alert delivery could not run: ${describeError(error)}`);
    } finally {
      this.running = false;
    }
  }
}
