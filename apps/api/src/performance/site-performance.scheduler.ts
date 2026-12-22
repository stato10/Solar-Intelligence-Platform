import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { describeError } from "../common/describe-error";
import { SitePerformanceService } from "./site-performance.service";

/**
 * Checks every connected site for a production drop, five minutes after each
 * telemetry sync tick (TelemetrySyncScheduler). It runs whether or not anyone
 * opens the app. Past-day weather is cached, so repeated runs on one day are cheap.
 */
@Injectable()
export class SitePerformanceScheduler {
  private readonly logger = new Logger(SitePerformanceScheduler.name);
  private running = false;

  constructor(private readonly performance: SitePerformanceService) {}

  @Cron("0 5-59/15 * * * *")
  async evaluateConnectedSites(): Promise<void> {
    if (this.running) return; // skip overlapping runs
    this.running = true;
    try {
      for (const siteId of await this.performance.findMonitoredSiteIds()) {
        try {
          await this.performance.evaluateSite(siteId);
        } catch (error) {
          this.logger.warn(`Production check failed for site ${siteId}: ${describeError(error)}`);
        }
      }
    } catch (error) {
      this.logger.warn(`Production check could not start: ${describeError(error)}`);
    } finally {
      this.running = false;
    }
  }
}
