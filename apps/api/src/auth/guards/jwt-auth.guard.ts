import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Request } from "express";
import { PrismaService } from "../../prisma/prisma.service";
import { extractBearerToken, verifyAccessToken } from "../jwt-token";

/** User context attached to authenticated requests as `req.user`. */
export interface RequestUser {
  sub: string;
  email: string;
  role: "owner" | "admin";
}

/**
 * Protects routes that require an authenticated user.
 *
 * Verifies the bearer JWT, then loads the user from the database so a
 * deleted user, a changed role or a revoked token (tokenVersion bump)
 * takes effect immediately instead of when the token expires.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  private readonly jwtSecret: string;

  constructor(
    configService: ConfigService,
    private readonly prisma: PrismaService
  ) {
    const secret = configService.get<string>("JWT_SECRET");
    if (!secret) {
      throw new Error("JWT_SECRET is required");
    }
    this.jwtSecret = secret;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request & { user?: RequestUser }>();
    const token = extractBearerToken(request.headers["authorization"]);
    if (!token) {
      throw new UnauthorizedException("Missing or malformed authorization token.");
    }

    const claims = verifyAccessToken(token, this.jwtSecret);
    if (!claims) {
      throw new UnauthorizedException("Invalid authorization token.");
    }

    const user = await this.prisma.user.findUnique({
      where: { id: claims.sub },
      select: { id: true, email: true, role: true, tokenVersion: true }
    });
    if (!user || user.tokenVersion !== claims.ver) {
      throw new UnauthorizedException("Invalid authorization token.");
    }

    // Role and email come from the database, never from the token.
    request.user = { sub: user.id, email: user.email, role: user.role };
    return true;
  }
}
