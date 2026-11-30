import { Inject, Injectable } from "@nestjs/common";
import { requestContext } from "../common/request-context.js";
import { CONTROL_DB } from "../database/tokens.js";
import type { AppTx, ControlPrismaClient } from "../database/prisma.factory.js";
import type { AuditActorType, Prisma } from "../generated/prisma/client.js";

export interface AuditEvent {
  tenantId: string | null;
  action: string;
  actorType?: AuditActorType;
  actorUserId?: string | null;
  targetType?: string;
  targetId?: string;
  /** Never put secrets, tokens, passwords or unnecessary PII here (SRS 10.3). */
  metadata?: Prisma.InputJsonValue;
}

/** Append-only audit trail (FR-084/085, NFR-021). */
@Injectable()
export class AuditService {
  constructor(@Inject(CONTROL_DB) private readonly controlDb: ControlPrismaClient) {}

  private row(e: AuditEvent) {
    const ctx = requestContext.get();
    return {
      tenantId: e.tenantId,
      action: e.action,
      actorType: e.actorType ?? (e.actorUserId ?? ctx?.principal?.userId ? "USER" : "SYSTEM"),
      actorUserId: e.actorUserId ?? ctx?.principal?.userId ?? null,
      targetType: e.targetType,
      targetId: e.targetId,
      metadata: e.metadata,
      ipAddress: ctx?.ip ?? null,
      userAgent: ctx?.userAgent ?? null,
      correlationId: ctx?.correlationId ?? null,
    };
  }

  /** Inside a tenant data-plane transaction: commits or rolls back with the change it records. */
  async inTenant(tx: AppTx, e: AuditEvent & { tenantId: string }) {
    await tx.auditLog.create({ data: this.row(e), select: { id: true } });
  }

  /** Control-plane events (authentication, platform actions). */
  async control(e: AuditEvent, tx?: Pick<ControlPrismaClient, "auditLog">) {
    await (tx ?? this.controlDb).auditLog.create({ data: this.row(e), select: { id: true } });
  }
}
