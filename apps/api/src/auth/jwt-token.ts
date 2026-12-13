import { sign, verify } from "jsonwebtoken";
import type { UserRole } from "../domain/users/entities/user.entity";

/** Claims carried by an access token. Role is informational only: guards
 *  always re-read the role from the database. */
export interface AccessTokenClaims {
  sub: string;
  email: string;
  role: UserRole;
  /** Matches User.tokenVersion; bumping it revokes every issued token. */
  ver: number;
}

export const ACCESS_TOKEN_TTL = "7d";
const JWT_ALGORITHM = "HS256";

export function signAccessToken(claims: AccessTokenClaims, secret: string): string {
  return sign(claims, secret, { algorithm: JWT_ALGORITHM, expiresIn: ACCESS_TOKEN_TTL });
}

/** Returns the verified claims, or null for any invalid, expired or malformed token. */
export function verifyAccessToken(token: string, secret: string): AccessTokenClaims | null {
  try {
    const parsed = verify(token, secret, { algorithms: [JWT_ALGORITHM] });
    if (typeof parsed !== "object" || parsed === null) {
      return null;
    }
    const claims = parsed as Record<string, unknown>;
    if (
      typeof claims.sub !== "string" ||
      typeof claims.email !== "string" ||
      (claims.role !== "owner" && claims.role !== "admin")
    ) {
      return null;
    }
    // Tokens issued before tokenVersion existed carry no `ver`; treat as 0.
    const ver = typeof claims.ver === "number" ? claims.ver : 0;
    return { sub: claims.sub, email: claims.email, role: claims.role, ver };
  } catch {
    return null;
  }
}

export function extractBearerToken(authHeader: string | string[] | undefined): string | null {
  if (typeof authHeader !== "string" || !authHeader.startsWith("Bearer ")) {
    return null;
  }
  const token = authHeader.slice("Bearer ".length).trim();
  return token.length > 0 ? token : null;
}
