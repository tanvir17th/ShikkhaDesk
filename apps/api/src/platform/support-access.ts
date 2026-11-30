import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Param, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { platformAuditQuerySchema, supportDecisionSchema, supportRequestSchema } from "@shikkhadesk/shared";
import { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import { can } from "../authz/access-policy.js";
import { CurrentPrincipal, RequirePermissions } from "../authz/decorators.js";
import type { Principal } from "../authz/principal.js";
import { AppException } from "../common/app-exception.js";
import { CONTROL_DB } from "../database/tokens.js";
import type { ControlPrismaClient } from "../database/prisma.factory.js";
import type { Prisma, SupportAccessGrant } from "../generated/prisma/client.js";

/** The caller's own ACTIVE, unexpired window for this tenant (grants are personal). */
export async function activeGrantFor(db: ControlPrismaClient, userId: string, tenantId: string) {
  return db.supportAccessGrant.findFirst({ where: { tenantId, requestedById: userId, status: "ACTIVE", expiresAt: { gt: new Date() } }, orderBy: { expiresAt: "desc" } });
}

const view = (g: SupportAccessGrant & { tenant?: { name: string; slug: string } }, names: Map<string, string>) => {
  const now = new Date();
  const state = g.status === "ACTIVE" && g.expiresAt && g.expiresAt <= now ? "EXPIRED" : g.status;
  return {
    id: g.id, tenantId: g.tenantId, tenant: g.tenant ?? null, reason: g.reason, durationMinutes: g.durationMinutes, status: state,
    requestedBy: names.get(g.requestedById) ?? null, requestedById: g.requestedById, decidedBy: g.decidedById ? (names.get(g.decidedById) ?? null) : null,
    decisionNote: g.decisionNote, createdAt: g.createdAt.toISOString(), decidedAt: g.decidedAt?.toISOString() ?? null,
    expiresAt: g.expiresAt?.toISOString() ?? null, revokedAt: g.revokedAt?.toISOString() ?? null,
  };
};

/**
 * FR-088 controlled support access.
 *   • Anyone with platform.support.access REQUESTS a window for one tenant, with a reason and
 *     a duration (15 min – 8 h).
 *   • A super admin (platform.tenants.manage) APPROVES or DENIES someone else's request; a
 *     super admin's own request is self-approved but recorded as such.
 *   • The window opens at approval and closes by itself; it can be REVOKED early, and
 *     suspending / archiving the tenant revokes it.
 *   • Access is read-only and in-console (no impersonation). Every request, decision and view is
 *     audited under the TENANT, so the school can see who looked and why.
 */
@ApiTags("platform")
@ApiBearerAuth()
@Controller({ path: "platform", version: "1" })
export class PlatformSupportController {
  constructor(
    @Inject(CONTROL_DB) private readonly db: ControlPrismaClient,
    private readonly audit: AuditService,
  ) {}

  private async names(ids: (string | null)[]) {
    const users = await this.db.user.findMany({ where: { id: { in: ids.filter((x): x is string => !!x) } }, select: { id: true, fullName: true } });
    return new Map(users.map((u) => [u.id, u.fullName]));
  }

  @Get("support-access")
  @RequirePermissions("platform.support.access")
  async list(@CurrentPrincipal() p: Principal) {
    // Super admins see every request; operators see their own.
    const rows = await this.db.supportAccessGrant.findMany({
      where: can(p, "platform.tenants.manage") ? {} : { requestedById: p.userId },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { tenant: { select: { name: true, slug: true } } },
    });
    const names = await this.names(rows.flatMap((r) => [r.requestedById, r.decidedById]));
    return rows.map((r) => view(r, names));
  }

  @Post("support-access")
  @RequirePermissions("platform.support.access")
  async request(@CurrentPrincipal() p: Principal, @Body({ schema: supportRequestSchema }) body: z.infer<typeof supportRequestSchema>) {
    const tenant = await this.db.tenant.findUnique({ where: { id: body.tenantId }, select: { status: true } });
    if (!tenant) throw new AppException("NOT_FOUND", "Tenant not found.");
    if (tenant.status === "ARCHIVED") throw new AppException("CONFLICT", "An archived tenant can’t be accessed.");
    if (await this.db.supportAccessGrant.findFirst({ where: { tenantId: body.tenantId, requestedById: p.userId, OR: [{ status: "PENDING" }, { status: "ACTIVE", expiresAt: { gt: new Date() } }] } })) {
      throw new AppException("CONFLICT", "You already have an open support request for this tenant.");
    }
    const selfApprove = can(p, "platform.tenants.manage");
    const now = new Date();
    const g = await this.db.$transaction(async (tx) => {
      const created = await tx.supportAccessGrant.create({
        data: {
          tenantId: body.tenantId, requestedById: p.userId, reason: body.reason, durationMinutes: body.durationMinutes,
          ...(selfApprove ? { status: "ACTIVE", decidedById: p.userId, decidedAt: now, decisionNote: "Self-approved (super admin)", expiresAt: new Date(now.getTime() + body.durationMinutes * 60_000) } : {}),
        },
      });
      await this.audit.control(
        { tenantId: body.tenantId, actorType: "PLATFORM_USER", actorUserId: p.userId, action: selfApprove ? "support.access.granted" : "support.access.requested", targetType: "support_access", targetId: created.id, metadata: { reason: body.reason, durationMinutes: body.durationMinutes, selfApproved: selfApprove } },
        tx,
      );
      return created;
    });
    return view(g, await this.names([g.requestedById, g.decidedById]));
  }

  @Post("support-access/:id/approve")
  @RequirePermissions("platform.tenants.manage")
  @HttpCode(HttpStatus.OK)
  approve(@CurrentPrincipal() p: Principal, @Param("id", { schema: z.uuid() }) id: string, @Body({ schema: supportDecisionSchema }) body: z.infer<typeof supportDecisionSchema>) {
    return this.decide(p, id, "ACTIVE", body.reason);
  }

  @Post("support-access/:id/deny")
  @RequirePermissions("platform.tenants.manage")
  @HttpCode(HttpStatus.OK)
  deny(@CurrentPrincipal() p: Principal, @Param("id", { schema: z.uuid() }) id: string, @Body({ schema: supportDecisionSchema }) body: z.infer<typeof supportDecisionSchema>) {
    return this.decide(p, id, "DENIED", body.reason);
  }

  /** The requester or a super admin can close a window early. */
  @Post("support-access/:id/revoke")
  @RequirePermissions("platform.support.access")
  @HttpCode(HttpStatus.OK)
  async revoke(@CurrentPrincipal() p: Principal, @Param("id", { schema: z.uuid() }) id: string) {
    const g = await this.db.supportAccessGrant.findUnique({ where: { id } });
    if (!g || (g.requestedById !== p.userId && !can(p, "platform.tenants.manage"))) throw new AppException("NOT_FOUND", "Support request not found.");
    if (g.status !== "PENDING" && g.status !== "ACTIVE") throw new AppException("CONFLICT", "This support access is already closed.");
    const updated = await this.db.$transaction(async (tx) => {
      const u = await tx.supportAccessGrant.update({ where: { id }, data: { status: "REVOKED", revokedAt: new Date() } });
      await this.audit.control({ tenantId: g.tenantId, actorType: "PLATFORM_USER", actorUserId: p.userId, action: "support.access.revoked", targetType: "support_access", targetId: id }, tx);
      return u;
    });
    return view(updated, await this.names([updated.requestedById, updated.decidedById]));
  }

  private async decide(p: Principal, id: string, to: "ACTIVE" | "DENIED", note?: string) {
    const g = await this.db.supportAccessGrant.findUnique({ where: { id } });
    if (!g) throw new AppException("NOT_FOUND", "Support request not found.");
    if (g.status !== "PENDING") throw new AppException("CONFLICT", "This request was already decided.");
    // Four-eyes: nobody approves their own request through this path.
    if (g.requestedById === p.userId) throw new AppException("FORBIDDEN", "You can’t decide your own support request.");
    const now = new Date();
    const updated = await this.db.$transaction(async (tx) => {
      const u = await tx.supportAccessGrant.update({
        where: { id },
        data: { status: to, decidedById: p.userId, decidedAt: now, decisionNote: note ?? null, expiresAt: to === "ACTIVE" ? new Date(now.getTime() + g.durationMinutes * 60_000) : null },
      });
      await this.audit.control({ tenantId: g.tenantId, actorType: "PLATFORM_USER", actorUserId: p.userId, action: to === "ACTIVE" ? "support.access.granted" : "support.access.denied", targetType: "support_access", targetId: id, metadata: { requestedBy: g.requestedById, note: note ?? null } }, tx);
      return u;
    });
    return view(updated, await this.names([updated.requestedById, updated.decidedById]));
  }

  // ── Platform audit log (FR-084/085 platform view) ─────────────────────────────
  @Get("audit-logs")
  @RequirePermissions("platform.audit.read")
  async auditLogs(@Query({ schema: platformAuditQuerySchema }) q: z.infer<typeof platformAuditQuerySchema>) {
    const where: Prisma.AuditLogWhereInput = {
      ...(q.scope === "platform" ? { OR: [{ tenantId: null }, { actorType: "PLATFORM_USER" }] } : {}),
      ...(q.tenantId ? { tenantId: q.tenantId } : {}),
      ...(q.action ? { action: { contains: q.action } } : {}),
      ...(q.actorType ? { actorType: q.actorType } : {}),
      ...(q.from || q.to ? { occurredAt: { ...(q.from ? { gte: new Date(`${q.from}T00:00:00+06:00`) } : {}), ...(q.to ? { lte: new Date(`${q.to}T23:59:59.999+06:00`) } : {}) } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.db.auditLog.count({ where }),
      this.db.auditLog.findMany({ where, orderBy: { occurredAt: "desc" }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { tenant: { select: { name: true, slug: true } } } }),
    ]);
    const names = await this.names(rows.map((r) => r.actorUserId));
    return {
      total, page: q.page, pageSize: q.pageSize,
      items: rows.map((r) => ({
        id: r.id, occurredAt: r.occurredAt.toISOString(), action: r.action, actorType: r.actorType, actor: r.actorUserId ? (names.get(r.actorUserId) ?? null) : null,
        tenant: r.tenant, targetType: r.targetType, targetId: r.targetId, ipAddress: r.ipAddress, correlationId: r.correlationId, metadata: r.metadata,
      })),
    };
  }

  // ── Dashboard KPIs (SRS §12) ───────────────────────────────────────────────────
  @Get("dashboard")
  @RequirePermissions("platform.tenants.read")
  async dashboard() {
    const now = new Date();
    const soon = new Date(now.getTime() + 14 * 86_400_000);
    const [byStatus, institutions, students, subs, openInvoices, trialsEnding, recent, pendingSupport] = await Promise.all([
      this.db.tenant.groupBy({ by: ["status"], _count: { _all: true } }),
      this.db.institution.count(),
      this.db.student.count({ where: { status: "ACTIVE" } }),
      this.db.subscription.findMany({ where: { status: { in: ["TRIALING", "ACTIVE", "PAST_DUE", "GRACE"] } }, select: { status: true, plan: { select: { code: true, name: true, priceMinor: true, currency: true, billingInterval: true } } } }),
      this.db.saasInvoice.aggregate({ where: { status: "OPEN" }, _sum: { totalMinor: true }, _count: { _all: true } }),
      this.db.subscription.count({ where: { status: "TRIALING", trialEndsAt: { gte: now, lte: soon } } }),
      this.db.auditLog.findMany({ where: { OR: [{ tenantId: null }, { actorType: "PLATFORM_USER" }] }, orderBy: { occurredAt: "desc" }, take: 10, include: { tenant: { select: { name: true } } } }),
      this.db.supportAccessGrant.count({ where: { status: "PENDING" } }),
    ]);
    const plans = new Map<string, { code: string; name: string; total: number; byStatus: Record<string, number> }>();
    const mrr: Record<string, bigint> = {};
    for (const s of subs) {
      const row = plans.get(s.plan.code) ?? { code: s.plan.code, name: s.plan.name, total: 0, byStatus: {} };
      row.total++;
      row.byStatus[s.status] = (row.byStatus[s.status] ?? 0) + 1;
      plans.set(s.plan.code, row);
      // Monthly recurring revenue from PAYING subscriptions (trials excluded), per currency.
      if (s.status !== "TRIALING") mrr[s.plan.currency] = (mrr[s.plan.currency] ?? 0n) + (s.plan.billingInterval === "YEARLY" ? s.plan.priceMinor / 12n : s.plan.priceMinor);
    }
    const names = await this.names(recent.map((r) => r.actorUserId));
    const status = Object.fromEntries(["TRIAL", "ACTIVE", "GRACE", "SUSPENDED", "ARCHIVED"].map((k) => [k, byStatus.find((b) => b.status === k)?._count._all ?? 0]));
    return {
      tenants: { total: Object.values(status).reduce((a, b) => a + b, 0), byStatus: status },
      institutions,
      activeStudents: students,
      subscriptions: { total: subs.length, byPlan: [...plans.values()].sort((a, b) => b.total - a.total) },
      mrrMinor: Object.fromEntries(Object.entries(mrr).map(([k, v]) => [k, v.toString()])),
      openInvoices: { count: openInvoices._count._all, totalMinor: (openInvoices._sum.totalMinor ?? 0n).toString() },
      trialsEndingSoon: trialsEnding,
      pendingSupportRequests: pendingSupport,
      recentEvents: recent.map((r) => ({ id: r.id, occurredAt: r.occurredAt.toISOString(), action: r.action, actor: r.actorUserId ? (names.get(r.actorUserId) ?? null) : null, tenant: r.tenant?.name ?? null })),
    };
  }
}
