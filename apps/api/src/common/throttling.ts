import { Injectable } from "@nestjs/common";
import { ThrottlerGuard, type ThrottlerModuleOptions } from "@nestjs/throttler";
import type { Request } from "express";
import { extractBearerToken, verifyAccessToken } from "../auth/jwt-token";

const MINUTE_MS = 60_000;

/**
 * Throttler registration. No guard is installed globally: much of the web
 * app's traffic is server-rendered and reaches the API from the Next.js
 * server's single IP, so a blanket per-IP limit would throttle every
 * visitor together. Limits are applied per route with
 * `@UseGuards(AppThrottlerGuard)` + `@Throttle(...)`.
 */
export const THROTTLER_OPTIONS: ThrottlerModuleOptions = [
  { name: "default", ttl: MINUTE_MS, limit: 120 }
];

/** Login/register (called from the browser): 10 per minute per IP. */
export const AUTH_THROTTLE = { default: { ttl: MINUTE_MS, limit: 10 } };

/** Public routes that run engine simulations (upgrade comparisons): 30 per minute per caller. */
export const ENGINE_COMPUTE_THROTTLE = { default: { ttl: MINUTE_MS, limit: 30 } };

/** Routes that spend paid third-party quota (OpenAI, vendor APIs): 20 per minute per user. */
export const PAID_API_THROTTLE = { default: { ttl: MINUTE_MS, limit: 20 } };

/**
 * Tracks authenticated callers by user id (so server-rendered requests are
 * limited per user, not per Next.js server), and anonymous callers by IP.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(req: Record<string, unknown>): Promise<string> {
    const request = req as unknown as Request;
    const token = extractBearerToken(request.headers?.authorization);
    const secret = process.env.JWT_SECRET;
    if (token && secret) {
      const claims = verifyAccessToken(token, secret);
      if (claims) {
        return `user:${claims.sub}`;
      }
    }
    return `ip:${request.ip ?? "unknown"}`;
  }
}
