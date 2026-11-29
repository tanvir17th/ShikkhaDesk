import { Body, Controller, Get, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { inviteMemberSchema, paginationQuerySchema, updateMembershipStatusSchema, type InviteMemberInput } from "@shikkhadesk/shared";
import { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import { visibleScope } from "../authz/access-policy.js";
import { CurrentPrincipal, RequirePermissions } from "../authz/decorators.js";
import type { Principal } from "../authz/principal.js";
import { AppException } from "../common/app-exception.js";
import { TenantDb } from "../database/tenant-db.service.js";
import { MembershipAdminService } from "../identity/membership-admin.service.js";

const id = z.uuid();
const memberSelect = {
  id: true,
  status: true,
  activatedAt: true,
  user: { select: { id: true, fullName: true, email: true, phone: true } },
  roles: { select: { scopeType: true, institutionId: true, campusId: true, role: { select: { key: true, name: true } } } },
} as const;

/**
 * Tenant data plane. Every query runs through TenantDb → RLS with the tenant taken
 * from the verified principal; ids from another tenant are simply "not found".
 */
@ApiTags("tenant")
@ApiBearerAuth()
@Controller({ path: "tenant", version: "1" })
export class TenancyController {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
    private readonly memberships: MembershipAdminService,
  ) {}

  @Get("members")
  @RequirePermissions("member.read")
  async members(@Query({ schema: paginationQuerySchema }) q: z.infer<typeof paginationQuerySchema>) {
    return this.db.run(async (tx) => {
      // Sequential on purpose: one transaction = one connection.
      const items = await tx.membership.findMany({ select: memberSelect, orderBy: { createdAt: "asc" }, skip: (q.page - 1) * q.pageSize, take: q.pageSize });
      const total = await tx.membership.count();
      return { items, total, page: q.page, pageSize: q.pageSize };
    });
  }

  @Get("members/:membershipId")
  @RequirePermissions("member.read")
  async member(@Param("membershipId", { schema: id }) membershipId: string) {
    const m = await this.db.run((tx) => tx.membership.findUnique({ where: { id: membershipId }, select: memberSelect }));
    if (!m) throw new AppException("NOT_FOUND", "Member not found.");
    return m;
  }

  @Post("members")
  @RequirePermissions("member.invite")
  invite(@CurrentPrincipal() p: Principal, @Body({ schema: inviteMemberSchema }) body: InviteMemberInput) {
    return this.memberships.invite(p, body);
  }

  @Patch("members/:membershipId/status")
  @RequirePermissions("member.manage")
  async setStatus(
    @CurrentPrincipal() p: Principal,
    @Param("membershipId", { schema: id }) membershipId: string,
    @Body({ schema: updateMembershipStatusSchema }) body: z.infer<typeof updateMembershipStatusSchema>,
  ) {
    if (membershipId === p.tenant!.membershipId) throw new AppException("FORBIDDEN", "You can’t change your own membership status.");
    const updated = await this.db.run(async (tx) => {
      const target = await tx.membership.findUnique({ where: { id: membershipId }, select: { userId: true, status: true, roles: { select: { role: { select: { key: true } } } } } });
      if (!target) throw new AppException("NOT_FOUND", "Member not found.");
      const targetIsOwner = target.roles.some((r) => r.role.key === "TENANT_OWNER");
      const callerIsOwner = p.tenant!.grants.some((g) => g.roleKey === "TENANT_OWNER");
      if (targetIsOwner && !callerIsOwner) throw new AppException("FORBIDDEN", "Only an owner can change another owner.");
      const now = new Date();
      await tx.membership.update({
        where: { id: membershipId },
        data: {
          status: body.status,
          activatedAt: body.status === "ACTIVE" ? now : undefined,
          suspendedAt: body.status === "SUSPENDED" ? now : undefined,
          revokedAt: body.status === "REVOKED" ? now : undefined,
        },
      });
      await this.audit.inTenant(tx, {
        tenantId: p.tenant!.tenantId,
        actorUserId: p.userId,
        action: "member.status_changed",
        targetType: "membership",
        targetId: membershipId,
        metadata: { from: target.status, to: body.status, reason: body.reason },
      });
      return { userId: target.userId };
    });
    if (body.status !== "ACTIVE") await this.memberships.revokeTenantSessions(updated.userId, p.tenant!.tenantId, `membership_${body.status.toLowerCase()}`);
    return { id: membershipId, status: body.status };
  }

  @Get("roles")
  @RequirePermissions("role.read")
  roles() {
    return this.db.run((tx) =>
      tx.role.findMany({
        orderBy: { key: "asc" },
        select: { id: true, key: true, name: true, nameBn: true, isSystem: true, permissions: { select: { permissionKey: true } } },
      }),
    );
  }

  /** Collection route: narrowed to the institutions the caller's grants cover (scoped ABAC). */
  @Get("institutions")
  @RequirePermissions("institution.read")
  institutions(@CurrentPrincipal() p: Principal) {
    const scope = visibleScope(p, "institution.read");
    return this.db.run(async (tx) => {
      let where = {};
      if (scope) {
        const viaCampus = scope.campusIds.length
          ? (await tx.campus.findMany({ where: { id: { in: scope.campusIds } }, select: { institutionId: true } })).map((c) => c.institutionId)
          : [];
        where = { id: { in: [...scope.institutionIds, ...viaCampus] } };
      }
      return tx.institution.findMany({ where, orderBy: { name: "asc" }, select: { id: true, code: true, name: true, nameBn: true, type: true, campuses: { select: { id: true, code: true, name: true } } } });
    });
  }

  /** Single-resource route: the permission must cover THIS campus (campus admins see only theirs). */
  @Get("campuses/:campusId")
  @RequirePermissions("campus.read", { campusParam: "campusId" })
  campus(@Param("campusId", { schema: id }) campusId: string) {
    return this.db.run((tx) => tx.campus.findUniqueOrThrow({ where: { id: campusId }, select: { id: true, code: true, name: true, address: true, institutionId: true } }));
  }

  @Get("audit-logs")
  @RequirePermissions("audit.read")
  auditLogs(@Query({ schema: paginationQuerySchema }) q: z.infer<typeof paginationQuerySchema>) {
    return this.db.run((tx) =>
      tx.auditLog.findMany({
        orderBy: { occurredAt: "desc" },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        select: { id: true, action: true, actorUserId: true, actorType: true, targetType: true, targetId: true, metadata: true, occurredAt: true, correlationId: true },
      }),
    );
  }

  /** FR-016: own plan, entitlements and status only. */
  @Get("subscription")
  @RequirePermissions("tenant.subscription.read")
  async subscription() {
    const sub = await this.db.run((tx) =>
      tx.subscription.findFirst({
        where: { status: { in: ["TRIALING", "ACTIVE", "PAST_DUE", "GRACE"] } },
        select: {
          id: true, status: true, currentPeriodStart: true, currentPeriodEnd: true, trialEndsAt: true,
          plan: { select: { code: true, name: true } },
          entitlements: { select: { featureKey: true, enabled: true, limitValue: true, source: true } },
          invoices: { orderBy: { periodStart: "desc" }, take: 12, select: { number: true, status: true, totalMinor: true, currency: true, dueAt: true, paidAt: true } },
        },
      }),
    );
    if (!sub) throw new AppException("NOT_FOUND", "No active subscription.");
    return { ...sub, invoices: sub.invoices.map((i) => ({ ...i, totalMinor: i.totalMinor.toString() })) };
  }
}
