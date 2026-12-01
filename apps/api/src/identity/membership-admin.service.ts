import { Inject, Injectable } from "@nestjs/common";
import { isPermission, TENANT_ROLE_TEMPLATES, type InviteMemberInput, type TenantRoleKey } from "@shikkhadesk/shared";
import { AuditService } from "../audit/audit.service.js";
import { canDelegate } from "../authz/access-policy.js";
import type { Principal, ResourceScope } from "../authz/principal.js";
import { AppException } from "../common/app-exception.js";
import { CONTROL_DB } from "../database/tokens.js";
import type { ControlPrismaClient } from "../database/prisma.factory.js";
import { NotificationPort } from "./notifications.js";

/**
 * Membership lifecycle operations that must touch the GLOBAL identity tables
 * (users, refresh tokens). Every query is pinned to principal.tenant.tenantId.
 */
@Injectable()
export class MembershipAdminService {
  constructor(
    @Inject(CONTROL_DB) private readonly db: ControlPrismaClient,
    private readonly audit: AuditService,
    private readonly notifications: NotificationPort,
  ) {}

  /** Validates one role grant (known role, allowed scope, no privilege escalation) → row data. */
  async resolveGrant(principal: Principal, a: { roleKey: string; scopeType: "TENANT" | "INSTITUTION" | "CAMPUS"; institutionId?: string | null; campusId?: string | null }) {
    const tenantId = principal.tenant!.tenantId;
    const role = await this.db.role.findFirst({ where: { tenantId, key: a.roleKey }, select: { id: true, permissions: { select: { permissionKey: true } } } });
    if (!role) throw new AppException("VALIDATION_FAILED", `Unknown role ${a.roleKey}.`);
    if (!TENANT_ROLE_TEMPLATES[a.roleKey as TenantRoleKey].allowedScopes.includes(a.scopeType)) {
      throw new AppException("VALIDATION_FAILED", `${a.roleKey} cannot be granted at ${a.scopeType} scope.`);
    }
    let target: ResourceScope = {};
    let institutionId: string | null = null;
    let campusId: string | null = null;
    if (a.scopeType === "INSTITUTION") {
      const inst = a.institutionId && (await this.db.institution.findFirst({ where: { id: a.institutionId, tenantId }, select: { id: true } }));
      if (!inst) throw new AppException("VALIDATION_FAILED", "Institution not found in this tenant.");
      institutionId = inst.id;
      target = { institutionId };
    } else if (a.scopeType === "CAMPUS") {
      const campus = a.campusId && (await this.db.campus.findFirst({ where: { id: a.campusId, tenantId }, select: { id: true, institutionId: true } }));
      if (!campus) throw new AppException("VALIDATION_FAILED", "Campus not found in this tenant.");
      campusId = campus.id;
      institutionId = campus.institutionId;
      target = { campusId, institutionId };
    }
    const perms = role.permissions.map((p) => p.permissionKey).filter(isPermission);
    if (!canDelegate(principal, perms, a.scopeType === "TENANT" ? {} : target) || (a.scopeType === "TENANT" && !principal.tenant!.grants.some((g) => g.scopeType === "TENANT"))) {
      throw new AppException("FORBIDDEN", `You can’t grant ${a.roleKey} at this scope.`);
    }
    return { roleId: role.id, scopeType: a.scopeType, institutionId, campusId };
  }

  /** FR-003: invite a person, with privilege-escalation checks on every role granted. */
  async invite(principal: Principal, input: InviteMemberInput) {
    const tenantId = principal.tenant!.tenantId;
    const grants: Awaited<ReturnType<MembershipAdminService["resolveGrant"]>>[] = [];
    for (const a of input.roles) grants.push(await this.resolveGrant(principal, a));

    const where = input.identifier.includes("@") ? { email: input.identifier } : { phone: input.identifier };
    const result = await this.db.$transaction(async (tx) => {
      const user =
        (await tx.user.findUnique({ where, select: { id: true, passwordHash: true } })) ??
        (await tx.user.create({ data: { ...where, fullName: input.fullName }, select: { id: true, passwordHash: true } }));
      const existing = await tx.membership.findUnique({ where: { tenantId_userId: { tenantId, userId: user.id } }, select: { id: true } });
      if (existing) throw new AppException("CONFLICT", "This person is already a member.");
      // Existing users with a password join immediately; new people activate via a set-password link.
      const active = !!user.passwordHash;
      const membership = await tx.membership.create({
        data: { tenantId, userId: user.id, status: active ? "ACTIVE" : "INVITED", activatedAt: active ? new Date() : null, createdById: principal.userId },
        select: { id: true, status: true },
      });
      await tx.membershipRole.createMany({
        data: grants.map((g) => ({ tenantId, membershipId: membership.id, grantedById: principal.userId, ...g })),
      });
      await this.audit.control(
        { tenantId, actorUserId: principal.userId, action: "member.invited", targetType: "membership", targetId: membership.id, metadata: { roles: input.roles.map((r) => `${r.roleKey}@${r.scopeType}`) } },
        tx,
      );
      return membership;
    });

    await this.notifications.send({ to: input.identifier, template: "member-invite", variables: { tenantId } });
    return result;
  }

  /** A password may be set by this school's admin only for a login no one else depends on. */
  async passwordBlock(userId: string, tenantId: string, tx: Pick<ControlPrismaClient, "user"> = this.db): Promise<string | null> {
    const u = await tx.user.findUniqueOrThrow({
      where: { id: userId },
      select: { memberships: { where: { tenantId: { not: tenantId } }, select: { id: true }, take: 1 }, platformRoles: { where: { revokedAt: null }, select: { id: true }, take: 1 } },
    });
    return u.memberships.length || u.platformRoles.length ? "This login is also used outside your school, so only its owner can change the password." : null;
  }

  /** Administrator-set password: unlocks, ends every session and pending reset link, audits. */
  async setPassword(o: { userId: string; tenantId: string; actorUserId: string; passwordHash: string; mustChangePassword: boolean; action: string; targetType: string; targetId: string }) {
    const { userId, tenantId } = o;
    await this.db.$transaction(async (tx) => {
      // Re-checked inside the transaction: the person may have joined another school meanwhile.
      const blocked = await this.passwordBlock(userId, tenantId, tx);
      if (blocked) throw new AppException("FORBIDDEN", blocked);
      const now = new Date();
      await tx.user.updateMany({ where: { id: userId }, data: { passwordHash: o.passwordHash, mustChangePassword: o.mustChangePassword, passwordChangedAt: now, failedLoginCount: 0, lockedUntil: null } });
      await tx.membership.updateMany({ where: { tenantId, userId, status: "INVITED" }, data: { status: "ACTIVE", activatedAt: now } });
      await tx.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now, revokedReason: "admin_password_reset" } });
      await tx.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: now } });
      await this.audit.control({ tenantId, actorUserId: o.actorUserId, action: o.action, targetType: o.targetType, targetId: o.targetId, metadata: { mustChangePassword: o.mustChangePassword } }, tx);
    });
  }

  /** Suspending/revoking a membership ends that user's sessions in this tenant immediately. */
  async revokeTenantSessions(userId: string, tenantId: string, reason: string) {
    await this.db.refreshToken.updateMany({
      where: { userId, activeTenantId: tenantId, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
  }
}
