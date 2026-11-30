import { randomBytes } from "node:crypto";
import { Body, Controller, Get, Inject, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { createTenantSchema, TENANT_TRANSITIONS, tenantListQuerySchema, tenantStatusChangeSchema, type CreateTenantInput } from "@shikkhadesk/shared";
import { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import { CurrentPrincipal, RequirePermissions } from "../authz/decorators.js";
import { can } from "../authz/access-policy.js";
import type { Principal } from "../authz/principal.js";
import { AppException } from "../common/app-exception.js";
import { serialize } from "../common/serialize.js";
import { CONTROL_DB } from "../database/tokens.js";
import type { ControlPrismaClient } from "../database/prisma.factory.js";
import type { Prisma } from "../generated/prisma/client.js";
import { PasswordService } from "../identity/password.service.js";
import { provisionTenant } from "./provisioning.js";
import { activeGrantFor } from "./support-access.js";

const LIVE_SUBSCRIPTION = ["TRIALING", "ACTIVE", "PAST_DUE", "GRACE"] as const;
/** 16 chars from an unambiguous alphabet — shown once to the platform admin. */
function temporaryPassword() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  return [...randomBytes(16)].map((b) => alphabet[b % alphabet.length]).join("");
}

/** SaaS console — tenant lifecycle (FR-010). Control-plane client: spans tenants by design. */
@ApiTags("platform")
@ApiBearerAuth()
@Controller({ path: "platform/tenants", version: "1" })
export class PlatformTenantsController {
  constructor(
    @Inject(CONTROL_DB) private readonly db: ControlPrismaClient,
    private readonly audit: AuditService,
    private readonly passwords: PasswordService,
  ) {}

  @Get()
  @RequirePermissions("platform.tenants.read")
  async list(@Query({ schema: tenantListQuerySchema }) q: z.infer<typeof tenantListQuerySchema>) {
    const where: Prisma.TenantWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.search ? { OR: [{ name: { contains: q.search, mode: "insensitive" } }, { slug: { contains: q.search.toLowerCase() } }] } : {}),
    };
    const tenants = await this.db.tenant.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 500,
      select: {
        id: true, slug: true, name: true, status: true, createdAt: true,
        subscriptions: { where: { status: { in: [...LIVE_SUBSCRIPTION] } }, orderBy: { createdAt: "desc" }, take: 1, select: { id: true, status: true, currentPeriodEnd: true, trialEndsAt: true, plan: { select: { code: true, name: true } } } },
        _count: { select: { memberships: true, institutions: true } },
      },
    });
    const students = await this.db.student.groupBy({ by: ["tenantId"], where: { tenantId: { in: tenants.map((t) => t.id) }, status: "ACTIVE" }, _count: { _all: true } });
    const studentCount = new Map(students.map((s) => [s.tenantId, s._count._all]));
    return tenants.map(({ subscriptions, _count, ...t }) => ({
      ...t,
      createdAt: t.createdAt.toISOString(),
      subscription: subscriptions[0]
        ? { id: subscriptions[0].id, status: subscriptions[0].status, plan: subscriptions[0].plan.code, planName: subscriptions[0].plan.name, currentPeriodEnd: subscriptions[0].currentPeriodEnd.toISOString(), trialEndsAt: subscriptions[0].trialEndsAt?.toISOString() ?? null }
        : null,
      memberCount: _count.memberships,
      institutionCount: _count.institutions,
      activeStudents: studentCount.get(t.id) ?? 0,
    }));
  }

  /**
   * Commercial facts are always visible to platform staff. Operational data (members, the
   * tenant's own audit trail) only with an ACTIVE, unexpired support grant held by the caller
   * (FR-088) — and every such view is audited under the tenant.
   */
  @Get(":tenantId")
  @RequirePermissions("platform.tenants.read")
  async detail(@CurrentPrincipal() p: Principal, @Param("tenantId", { schema: z.uuid() }) tenantId: string) {
    const t = await this.db.tenant.findUnique({
      where: { id: tenantId },
      select: {
        id: true, slug: true, name: true, status: true, timezone: true, defaultLocale: true, createdAt: true, archivedAt: true,
        institutions: { orderBy: { createdAt: "asc" }, select: { id: true, code: true, name: true, nameBn: true, type: true, eiin: true, isActive: true, _count: { select: { campuses: true } } } },
        subscriptions: {
          orderBy: { createdAt: "desc" },
          take: 5,
          select: {
            id: true, status: true, startedAt: true, currentPeriodStart: true, currentPeriodEnd: true, trialEndsAt: true, graceEndsAt: true, canceledAt: true,
            plan: { select: { code: true, name: true, priceMinor: true, currency: true, billingInterval: true } },
            entitlements: { where: { effectiveTo: null }, select: { featureKey: true, enabled: true, limitValue: true, source: true } },
          },
        },
        saasInvoices: { orderBy: { createdAt: "desc" }, take: 10, select: { id: true, number: true, status: true, totalMinor: true, currency: true, periodStart: true, periodEnd: true, dueAt: true, paidAt: true } },
        _count: { select: { memberships: true } },
      },
    });
    if (!t) throw new AppException("NOT_FOUND", "Tenant not found.");
    const activeStudents = await this.db.student.count({ where: { tenantId, status: "ACTIVE" } });
    const grant = await activeGrantFor(this.db, p.userId, tenantId);
    let support: { members: unknown[]; audit: unknown[] } | null = null;
    if (grant) {
      const members = await this.db.membership.findMany({
        where: { tenantId },
        orderBy: { createdAt: "asc" },
        select: { id: true, status: true, createdAt: true, user: { select: { fullName: true, email: true, phone: true, lastLoginAt: true } }, roles: { select: { scopeType: true, role: { select: { key: true } } } } },
      });
      const audit = await this.db.auditLog.findMany({ where: { tenantId }, orderBy: { occurredAt: "desc" }, take: 50, select: { id: true, action: true, actorType: true, actorUserId: true, targetType: true, occurredAt: true } });
      support = {
        members: members.map((m) => ({ id: m.id, status: m.status, name: m.user.fullName, identifier: m.user.email ?? m.user.phone, lastLoginAt: m.user.lastLoginAt?.toISOString() ?? null, roles: m.roles.map((r) => r.role.key) })),
        audit: audit.map((a) => ({ ...a, occurredAt: a.occurredAt.toISOString() })),
      };
      await this.audit.control({ tenantId, actorType: "PLATFORM_USER", actorUserId: p.userId, action: "support.access.viewed", targetType: "tenant", targetId: tenantId, metadata: { grantId: grant.id, sections: ["members", "audit"] } });
    }
    return {
      ...(serialize({ ...t, saasInvoices: undefined, subscriptions: undefined }) as object),
      subscriptions: t.subscriptions.map((s) => ({
        ...s, startedAt: s.startedAt.toISOString(), currentPeriodStart: s.currentPeriodStart.toISOString(), currentPeriodEnd: s.currentPeriodEnd.toISOString(),
        trialEndsAt: s.trialEndsAt?.toISOString() ?? null, graceEndsAt: s.graceEndsAt?.toISOString() ?? null, canceledAt: s.canceledAt?.toISOString() ?? null,
        plan: { ...s.plan, priceMinor: s.plan.priceMinor.toString() },
      })),
      invoices: t.saasInvoices.map((i) => ({ ...i, totalMinor: i.totalMinor.toString(), periodStart: i.periodStart.toISOString(), periodEnd: i.periodEnd.toISOString(), dueAt: i.dueAt?.toISOString() ?? null, paidAt: i.paidAt?.toISOString() ?? null })),
      memberCount: t._count.memberships,
      activeStudents,
      transitions: TENANT_TRANSITIONS[t.status],
      supportAccess: grant ? { grantId: grant.id, expiresAt: grant.expiresAt!.toISOString() } : null,
      support,
      can: { manage: can(p, "platform.tenants.manage"), billing: can(p, "platform.billing.manage"), requestSupport: can(p, "platform.support.access") },
    };
  }

  /** Wizard: tenant + roles + subscription + (optional) first institution & campus + owner, atomically. */
  @Post()
  @RequirePermissions("platform.tenants.manage")
  async create(@CurrentPrincipal() p: Principal, @Body({ schema: createTenantSchema }) body: CreateTenantInput) {
    const owner = body.owner.identifier.includes("@") ? { email: body.owner.identifier } : { phone: body.owner.identifier };
    const existing = await this.db.user.findUnique({ where: owner, select: { id: true, passwordHash: true } });
    const temp = !existing && body.owner.issueTemporaryPassword ? temporaryPassword() : null;
    const result = await this.db.$transaction(async (tx) => {
      const r = await provisionTenant(tx, {
        name: body.name,
        slug: body.slug,
        planCode: body.planCode,
        timezone: body.timezone,
        defaultLocale: body.defaultLocale,
        owner: { ...owner, fullName: body.owner.fullName, passwordHash: temp ? await this.passwords.hash(temp) : null },
        createdById: p.userId,
      });
      let institution: { id: string; campusId: string } | null = null;
      if (body.institution) {
        const i = await tx.institution.create({
          data: { tenantId: r.tenant.id, code: body.institution.code, name: body.institution.name, nameBn: body.institution.nameBn ?? null, type: body.institution.type, eiin: body.institution.eiin ?? null, timezone: r.tenant.timezone },
        });
        const c = await tx.campus.create({ data: { tenantId: r.tenant.id, institutionId: i.id, code: body.institution.campus.code, name: body.institution.campus.name, address: body.institution.campus.address ?? null } });
        institution = { id: i.id, campusId: c.id };
      }
      await this.audit.control(
        {
          tenantId: r.tenant.id, actorType: "PLATFORM_USER", actorUserId: p.userId, action: "tenant.created_by_platform", targetType: "tenant", targetId: r.tenant.id,
          metadata: { slug: r.tenant.slug, plan: body.planCode, institution: body.institution?.code ?? null, ownerExisting: !!existing, temporaryPassword: !!temp },
        },
        tx,
      );
      return { ...r, institution };
    });
    return {
      id: result.tenant.id,
      slug: result.tenant.slug,
      status: result.tenant.status,
      ownerMembershipId: result.ownerMembershipId,
      institutionId: result.institution?.id ?? null,
      campusId: result.institution?.campusId ?? null,
      owner: { existingAccount: !!existing, activated: !!existing?.passwordHash || !!temp },
      // Shown exactly once; never stored in clear text or logged.
      temporaryPassword: temp,
    };
  }

  @Patch(":tenantId/status")
  @RequirePermissions("platform.tenants.manage")
  async setStatus(
    @CurrentPrincipal() p: Principal,
    @Param("tenantId", { schema: z.uuid() }) tenantId: string,
    @Body({ schema: tenantStatusChangeSchema }) body: z.infer<typeof tenantStatusChangeSchema>,
  ) {
    const before = await this.db.tenant.findUnique({ where: { id: tenantId }, select: { status: true } });
    if (!before) throw new AppException("NOT_FOUND", "Tenant not found.");
    if (before.status === body.status) throw new AppException("CONFLICT", `The tenant is already ${body.status.toLowerCase()}.`);
    if (!TENANT_TRANSITIONS[before.status].includes(body.status)) {
      throw new AppException("CONFLICT", `A ${before.status.toLowerCase()} tenant can’t become ${body.status.toLowerCase()}.`);
    }
    await this.db.$transaction(async (tx) => {
      await tx.tenant.update({ where: { id: tenantId }, data: { status: body.status, archivedAt: body.status === "ARCHIVED" ? new Date() : null } });
      if (body.status === "SUSPENDED" || body.status === "ARCHIVED") {
        // Cut everyone off immediately: sessions + any open support windows.
        await tx.refreshToken.updateMany({ where: { activeTenantId: tenantId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: "tenant_suspended" } });
        await tx.supportAccessGrant.updateMany({ where: { tenantId, status: { in: ["PENDING", "ACTIVE"] } }, data: { status: "REVOKED", revokedAt: new Date() } });
      }
      await this.audit.control(
        { tenantId, actorType: "PLATFORM_USER", actorUserId: p.userId, action: "tenant.status_changed", targetType: "tenant", targetId: tenantId, metadata: { from: before.status, to: body.status, reason: body.reason } },
        tx,
      );
    });
    return { id: tenantId, status: body.status };
  }
}
