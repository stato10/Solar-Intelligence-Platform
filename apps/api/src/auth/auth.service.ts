import { Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { compare, hash } from "bcryptjs";
import { PrismaService } from "../prisma/prisma.service";
import { LoginDto } from "./dto/login.dto";
import { RegisterDto } from "./dto/register.dto";
import { AuthUser } from "./interfaces/auth-user.interface";
import { signAccessToken } from "./jwt-token";

const BCRYPT_COST = 12;

/**
 * bcrypt hash (same cost as real hashes) of a random value. Login compares
 * against it when the user does not exist or has no password, so response
 * timing doesn't reveal which emails are registered.
 */
const TIMING_EQUALIZER_HASH = "$2b$12$sLMIfFYzc3jQUw8NPJ5yHebQ.Lo0ZHQB1U7PbXW.qb3W1l0fqvejC";

interface UserRecord {
  id: string;
  fullName: string;
  email: string;
  role: "owner" | "admin";
  tokenVersion: number;
}

@Injectable()
export class AuthService {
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

  async register(payload: RegisterDto) {
    const email = payload.email;
    const existing = await this.prisma.user.findUnique({
      where: { email }
    });

    if (existing) {
      return this.buildResponse({ message: "User already exists" }, false);
    }

    const passwordHash = await hash(payload.password, BCRYPT_COST);
    const newUser = await this.prisma.user.create({
      data: {
        fullName: payload.fullName,
        email,
        role: "owner",
        passwordHash
      }
    });

    return this.buildResponse(
      {
        user: this.publicUser(newUser),
        accessToken: this.createAccessToken(newUser)
      },
      true
    );
  }

  async login(payload: LoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: payload.email }
    });

    const passwordMatches = await compare(
      payload.password,
      user?.passwordHash ?? TIMING_EQUALIZER_HASH
    );
    if (!user || !user.passwordHash || !passwordMatches) {
      throw new UnauthorizedException("Invalid credentials");
    }

    return this.buildResponse(
      {
        user: this.publicUser(user),
        accessToken: this.createAccessToken(user)
      },
      true
    );
  }

  /** Called behind JwtAuthGuard. Invalidates all of the user's access tokens. */
  async logout(userId: string) {
    await this.prisma.user.update({
      where: { id: userId },
      data: { tokenVersion: { increment: 1 } }
    });
    return this.buildResponse({ loggedOut: true }, true);
  }

  /** Called behind JwtAuthGuard, which has already loaded and validated the user. */
  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId }
    });
    if (!user) {
      throw new UnauthorizedException("User not found");
    }

    return this.buildResponse({ user: this.publicUser(user) }, true);
  }

  private publicUser(user: UserRecord): AuthUser {
    return {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      role: user.role
    };
  }

  private createAccessToken(user: UserRecord): string {
    return signAccessToken(
      { sub: user.id, email: user.email, role: user.role, ver: user.tokenVersion },
      this.jwtSecret
    );
  }

  private buildResponse(data: unknown, success: boolean) {
    return {
      success,
      data,
      meta: {
        timestamp: new Date().toISOString(),
        version: "v1"
      }
    };
  }
}
