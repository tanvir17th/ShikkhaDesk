import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { ENV, type Env } from "../config/env.js";

export interface AccessClaims {
  sub: string;
  /** Session (refresh-token family) id — revoking the family kills its access tokens too. */
  sid: string;
  /** Active tenant, or null before selection. Re-verified against membership on every request. */
  tid: string | null;
  typ: "access";
}

@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async issueAccess(claims: Omit<AccessClaims, "typ">) {
    const expiresAt = new Date(Date.now() + this.env.ACCESS_TOKEN_TTL_SECONDS * 1000);
    const token = await this.jwt.signAsync({ ...claims, typ: "access" } satisfies AccessClaims, {
      secret: this.env.JWT_ACCESS_SECRET,
      algorithm: "HS256",
      issuer: this.env.JWT_ISSUER,
      audience: this.env.JWT_AUDIENCE,
      expiresIn: this.env.ACCESS_TOKEN_TTL_SECONDS,
      jwtid: randomUUID(),
    });
    return { token, expiresAt };
  }

  verifyAccess(token: string): Promise<AccessClaims & { exp: number }> {
    return this.jwt.verifyAsync(token, {
      secret: this.env.JWT_ACCESS_SECRET,
      algorithms: ["HS256"],
      issuer: this.env.JWT_ISSUER,
      audience: this.env.JWT_AUDIENCE,
    });
  }

  /** 256-bit opaque token; only its SHA-256 is persisted (SRS 10.1). */
  newOpaqueToken() {
    const token = randomBytes(32).toString("base64url");
    return { token, hash: TokenService.hash(token) };
  }

  refreshExpiry() {
    return new Date(Date.now() + this.env.REFRESH_TOKEN_TTL_DAYS * 86_400_000);
  }

  static hash(token: string) {
    return createHash("sha256").update(token).digest("hex");
  }
}
