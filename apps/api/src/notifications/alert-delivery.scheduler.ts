import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { describeError } from "../common/describe-error";
import { AlertDeliveryService } from "./alert-delivery.service";

/** Every five minutes, so an alert follows its check closely and quiet hours end on time. */
@Injectable()
export class AlertDeliveryScheduler {
  private readonly logger = new Logger(AlertDeliveryScheduler.name);
  private running = false;

  constructor(private readonly deliveries: AlertDeliveryService) {}

  @Cron("30 */5 * * * *")
  async deliver(): Promise<void> {
    if (this.running) return; // skip overlapping runs
    this.running = true;
    try {
      await this.deliveries.deliverDue();
    } catch (error) {
      this.logger.warn(`Alert delivery could not run: ${describeError(error)}`);
    } finally {
      this.running = false;
    }
  }
}
