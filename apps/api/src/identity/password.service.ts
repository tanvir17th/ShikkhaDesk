import { Injectable } from "@nestjs/common";
import argon2 from "argon2";

/**
 * Argon2id (NFR-007, SRS 10.1). Parameters follow the OWASP Password Storage Cheat
 * Sheet first option (m=19 MiB, t=2, p=1); raise as hardware allows — existing hashes
 * are transparently upgraded on next successful login via needsRehash().
 */
const OPTIONS = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

@Injectable()
export class PasswordService {
  /** Verified against when the account doesn't exist, so timing doesn't reveal existence. */
  private readonly dummyHash = argon2.hash("shikkhadesk-timing-equaliser", OPTIONS);

  hash(plain: string): Promise<string> {
    return argon2.hash(plain, OPTIONS);
  }

  async verify(hash: string | null | undefined, plain: string): Promise<boolean> {
    try {
      return await argon2.verify(hash ?? (await this.dummyHash), plain);
    } catch {
      return false;
    }
  }

  async verifyAgainstDummy(plain: string): Promise<void> {
    await this.verify(null, plain);
  }

  needsRehash(hash: string): boolean {
    return argon2.needsRehash(hash, OPTIONS);
  }
}
