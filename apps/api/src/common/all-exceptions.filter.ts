import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger
} from "@nestjs/common";
import type { Request, Response } from "express";

interface ErrorBody {
  statusCode: number;
  message: string | string[];
  error: string;
  correlationId?: string;
  path: string;
  timestamp: string;
}

/** Prisma errors we can map to a client error instead of a 500. */
const PRISMA_STATUS: Record<string, { status: HttpStatus; message: string }> = {
  P2002: { status: HttpStatus.CONFLICT, message: "A record with these values already exists." },
  P2003: { status: HttpStatus.CONFLICT, message: "A related record does not exist." },
  P2025: { status: HttpStatus.NOT_FOUND, message: "Record not found." }
};

function prismaErrorCode(exception: unknown): string | undefined {
  if (typeof exception !== "object" || exception === null) return undefined;
  const candidate = exception as { name?: unknown; code?: unknown };
  return candidate.name === "PrismaClientKnownRequestError" && typeof candidate.code === "string"
    ? candidate.code
    : undefined;
}

/**
 * One error shape for every failure. HttpExceptions keep Nest's body
 * (`statusCode`, `message`, `error`), so clients are unaffected; every
 * response also carries the request's correlation id. Unexpected errors
 * are logged with their stack and answered with a generic 500, so database
 * or library internals never reach the client.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger("Exceptions");

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const correlationId = response.locals?.correlationId as string | undefined;

    const body = this.toBody(exception, request, correlationId);
    if (body.statusCode >= 500) {
      this.logger.error(
        JSON.stringify({
          event: "request.error",
          correlationId,
          method: request.method,
          path: request.originalUrl,
          statusCode: body.statusCode
        }),
        exception instanceof Error ? exception.stack : String(exception)
      );
    }

    if (response.headersSent) return;
    response.status(body.statusCode).json(body);
  }

  private toBody(exception: unknown, request: Request, correlationId?: string): ErrorBody {
    const base = { correlationId, path: request.originalUrl, timestamp: new Date().toISOString() };

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const payload = exception.getResponse();
      if (typeof payload === "string") {
        return { statusCode: status, message: payload, error: exception.name, ...base };
      }
      const { message, error } = payload as { message?: string | string[]; error?: string };
      return {
        statusCode: status,
        message: message ?? exception.message,
        error: error ?? exception.name,
        ...base
      };
    }

    const mapped = PRISMA_STATUS[prismaErrorCode(exception) ?? ""];
    if (mapped) {
      return {
        statusCode: mapped.status,
        message: mapped.message,
        error: HttpStatus[mapped.status] ?? "Error",
        ...base
      };
    }

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: "Internal server error",
      error: "Internal Server Error",
      ...base
    };
  }
}
