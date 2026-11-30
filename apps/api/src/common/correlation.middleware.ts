import { randomUUID } from "node:crypto";
import { Injectable, type NestMiddleware } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";
import { resolveClientIp } from "./client-ip.js";
import { requestContext } from "./request-context.js";

const SAFE_ID = /^[A-Za-z0-9._-]{8,64}$/;

/** Assigns a correlation id (NFR-017) and opens the per-request async context. */
@Injectable()
export class CorrelationMiddleware implements NestMiddleware {
  constructor(private readonly bffSecret?: string) {}

  use(req: Request, res: Response, next: NextFunction) {
    const ip = resolveClientIp(req, this.bffSecret);
    (req as Request & { clientIp?: string | null }).clientIp = ip;
    const incoming = req.header("x-correlation-id");
    const correlationId = incoming && SAFE_ID.test(incoming) ? incoming : randomUUID();
    res.setHeader("x-correlation-id", correlationId);
    requestContext.run(
      { correlationId, ip, userAgent: req.header("user-agent")?.slice(0, 255) ?? null },
      next,
    );
  }
}
