import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from "@nestjs/common";
import { map, type Observable } from "rxjs";

export const API_VERSION = "v1";

interface Envelope {
  success: boolean;
  data?: unknown;
  meta?: Record<string, unknown>;
}

function isEnvelope(value: unknown): value is Envelope {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as { success?: unknown }).success === "boolean"
  );
}

/**
 * Stamps `meta.timestamp` and `meta.version` onto every `{ success, data }`
 * envelope, so controllers only add the meta that is specific to them
 * (e.g. pagination). Values a controller sets itself are kept.
 */
@Injectable()
export class ResponseMetaInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      map((body) => {
        if (!isEnvelope(body)) return body;
        return {
          ...body,
          meta: {
            timestamp: new Date().toISOString(),
            version: API_VERSION,
            ...(body.meta ?? {})
          }
        };
      })
    );
  }
}
