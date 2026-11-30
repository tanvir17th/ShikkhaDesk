import { timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { Injectable } from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";
import type { Request } from "express";

/** Header the Next.js BFF uses to pass the visitor's IP, authenticated by BFF_SHARED_SECRET. */
export const CLIENT_IP_HEADER = "x-sd-client-ip";
export const BFF_SECRET_HEADER = "x-sd-bff-secret";

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * The browser never talks to the API directly — every call is relayed by the web server,
 * so the socket IP is the web host's. The BFF forwards the visitor's IP; it is believed ONLY
 * when the request also carries the shared secret. Anyone else gets their socket IP.
 */
export function resolveClientIp(req: Request, secret: string | undefined): string | null {
  if (secret) {
    const presented = req.header(BFF_SECRET_HEADER);
    const ip = req.header(CLIENT_IP_HEADER)?.trim();
    if (presented && ip && isIP(ip) && same(presented, secret)) return ip;
  }
  return req.ip ?? null;
}

/** Rate limits per real visitor (login limits would otherwise be shared by everyone behind the BFF). */
@Injectable()
export class ClientIpThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(req: Record<string, unknown>): Promise<string> {
    return ((req as { clientIp?: string }).clientIp ?? (req as { ip?: string }).ip ?? "unknown") as string;
  }
}
