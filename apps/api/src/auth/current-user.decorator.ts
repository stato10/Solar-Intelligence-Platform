import { createParamDecorator, ExecutionContext, InternalServerErrorException } from "@nestjs/common";
import type { RequestUser } from "./guards/jwt-auth.guard";

/**
 * The authenticated user that `JwtAuthGuard` attached to the request.
 * Only valid on routes behind the guard; using it elsewhere is a bug, so it
 * fails loudly instead of returning undefined.
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): RequestUser => {
    const request = context.switchToHttp().getRequest<{ user?: RequestUser }>();
    if (!request.user) {
      throw new InternalServerErrorException("CurrentUser used on a route without JwtAuthGuard.");
    }
    return request.user;
  }
);
