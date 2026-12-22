import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { describeError } from "../common/describe-error";
import { AlertDeliveryService } from "./alert-delivery.service";

/**
 * Seven minutes after each production check (SitePerformanceScheduler), which
 * itself follows a telemetry sync: a drop that is over is closed before this runs.
 */
@Injectable()
export class AlertDeliveryScheduler {
  private readonly logger = new Logger(AlertDeliveryScheduler.name);
  private running = false;

  constructor(private readonly deliveries: AlertDeliveryService) {}

  @Cron("0 12-59/15 * * * *")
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
