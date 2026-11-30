import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Injectable, Param, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import {
  EMPLOYMENT_BLOCKS_LOGIN, EMPLOYMENT_ENDED, employeeStatusSchema, isPermission, STAFF_LOGIN_ROLES, staffAccountSchema, staffInviteSchema, staffLoginToggleSchema,
  staffPasswordResetSchema, type StaffLoginRole,
} from "@shikkhadesk/shared";
import { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import { can, canDelegate } from "../authz/access-policy.js";
import { CurrentPrincipal, RequirePermissions } from "../authz/decorators.js";
import type { Principal } from "../authz/principal.js";
import { assertCan } from "../authz/scope.js";
import { AppException } from "../common/app-exception.js";
import { toDate, todayIso } from "../common/dates.js";
import type { AppTx, ControlPrismaClient } from "../database/prisma.factory.js";
import { TenantDb } from "../database/tenant-db.service.js";
import { CONTROL_DB } from "../database/tokens.js";
import { MembershipAdminService } from "../identity/membership-admin.service.js";
import { PasswordService } from "../identity/password.service.js";
import { InvitationsService } from "../invitations/invitations.service.js";

const id = z.uuid();
type Perm = "staff.read" | "staff.manage";

/**
 * Staff logins (FR-003 / FR-039). A login is GLOBAL — one person, possibly several schools — so:
 *   • a role may be given only by someone who could delegate every permission in it;
 *   • nobody manages a login that outranks them, or their own;
 *   • a password may be SET only for a login that belongs to this school alone and holds no
 *     platform role — otherwise one school's admin could take over an account at another.
 */
@Injectable()
export class StaffAccountsService {
  constructor(
    private readonly db: TenantDb,
    @Inject(CONTROL_DB) private readonly control: ControlPrismaClient,
    private readonly audit: AuditService,
    private readonly members: MembershipAdminService,
    private readonly passwords: PasswordService,
    private readonly invitations: InvitationsService,
  ) {}

  private async load(tx: AppTx, p: Principal, employeeId: string, permission: Perm) {
    const e = await tx.employee.findUnique({ where: { id: employeeId }, include: { campus: { select: { institutionId: true } }, tenant: { select: { slug: true } }, teacher: { select: { id: true } } } });
    if (!e) throw new AppException("NOT_FOUND", "Staff member not found.");
    assertCan(p, permission, { institutionId: e.campus.institutionId, campusId: e.campusId });
    return e;
  }

  private membership(tx: AppTx, tenantId: string, userId: string) {
    return tx.membership.findUnique({
      where: { tenantId_userId: { tenantId, userId } },
      include: { roles: { include: { role: { select: { key: true, permissions: { select: { permissionKey: true } } } } } } },
    });
  }

  /** Why the caller may NOT manage this login; null when they may. */
  private outranked(p: Principal, m: Awaited<ReturnType<StaffAccountsService["membership"]>>, userId: string): string | null {
    if (userId === p.userId) return "You can’t manage your own login here.";
    const ok = (m?.roles ?? []).every((r) => canDelegate(p, r.role.permissions.map((x) => x.permissionKey).filter(isPermission), r.scopeType === "TENANT" ? {} : { institutionId: r.institutionId, campusId: r.campusId }));
    return ok ? null : "This person has roles you aren’t allowed to manage.";
  }

  private roleOptions(p: Principal, e: { campusId: string; campus: { institutionId: string } }) {
    return Promise.all(
      (Object.keys(STAFF_LOGIN_ROLES) as StaffLoginRole[]).map((k) => this.members.resolveGrant(p, this.grantFor(k, e)).then(() => k, () => null)),
    ).then((r) => r.filter((k): k is StaffLoginRole => !!k));
  }

  private grantFor(roleKey: StaffLoginRole, e: { campusId: string; campus: { institutionId: string } }) {
    return STAFF_LOGIN_ROLES[roleKey] === "CAMPUS"
      ? { roleKey, scopeType: "CAMPUS" as const, campusId: e.campusId }
      : { roleKey, scopeType: "INSTITUTION" as const, institutionId: e.campus.institutionId };
  }

  /** A password may be set by this school's admin only for a login no one else depends on. */
  private async passwordBlock(userId: string, tenantId: string): Promise<string | null> {
    const u = await this.control.user.findUniqueOrThrow({
      where: { id: userId },
      select: { memberships: { where: { tenantId: { not: tenantId } }, select: { id: true }, take: 1 }, platformRoles: { where: { revokedAt: null }, select: { id: true }, take: 1 } },
    });
    return u.memberships.length || u.platformRoles.length ? "This login is also used outside your school, so only its owner can change the password." : null;
  }

  async account(p: Principal, employeeId: string) {
    return this.db.run(async (tx) => {
      const e = await this.load(tx, p, employeeId, "staff.read");
      const target = { institutionId: e.campus.institutionId, campusId: e.campusId };
      const manage = can(p, "staff.manage", target) && can(p, "member.manage", target);
      const invite = can(p, "staff.manage", target) && can(p, "member.invite", target);
      const inv = await tx.portalInvitation.findFirst({ where: { employeeId }, orderBy: { createdAt: "desc" }, select: { id: true, roleKey: true, expiresAt: true, usedAt: true, revokedAt: true } });
      const invitation = inv && { id: inv.id, roleKey: inv.roleKey, expiresAt: inv.expiresAt.toISOString(), status: inv.usedAt ? "USED" : inv.revokedAt ? "REVOKED" : inv.expiresAt <= new Date() ? "EXPIRED" : "OPEN" };
      if (!e.userId) {
        return {
          linked: false as const, invitation, email: e.email, phone: e.phone, suggestedRole: e.teacher ? "TEACHER" : "ACCOUNTANT",
          roleOptions: invite ? await this.roleOptions(p, e) : [], can: { invite: invite && !EMPLOYMENT_BLOCKS_LOGIN.includes(e.status) },
        };
      }
      const m = await this.membership(tx, e.tenantId, e.userId);
      const u = await tx.user.findUnique({ where: { id: e.userId }, select: { email: true, phone: true, status: true, lastLoginAt: true } });
      const blocked = this.outranked(p, m, e.userId);
      const flags = await this.control.user.findUnique({ where: { id: e.userId }, select: { mustChangePassword: true } });
      const passwordBlocked = blocked ?? (await this.passwordBlock(e.userId, e.tenantId));
      return {
        linked: true as const,
        login: { email: u?.email ?? null, phone: u?.phone ?? null, employeeLogin: `${e.employeeNo}@${e.tenant.slug}`, lastLoginAt: u?.lastLoginAt?.toISOString() ?? null, mustChangePassword: !!flags?.mustChangePassword },
        status: u?.status !== "ACTIVE" ? "DISABLED" : (m?.status ?? "REVOKED"),
        roles: (m?.roles ?? []).map((r) => r.role.key),
        can: { toggle: manage && !blocked && !!m, resetPassword: manage && !passwordBlocked && !!m },
        blockedReason: manage ? (blocked ?? passwordBlocked) : null,
      };
    });
  }

  /** Option (a): copyable / e-mailed single-use link through /accept-invite. */
  async invite(p: Principal, employeeId: string, input: z.infer<typeof staffInviteSchema>) {
    const e = await this.db.run((tx) => this.load(tx, p, employeeId, "staff.manage"));
    this.assertCanOpen(e);
    await this.members.resolveGrant(p, this.grantFor(input.roleKey, e)); // no privilege escalation
    return this.invitations.createForEmployee(p, { id: e.id, fullName: e.fullName, email: e.email, tenantId: e.tenantId, roleKey: input.roleKey }, input);
  }

  private assertCanOpen(e: { userId: string | null; status: (typeof EMPLOYMENT_BLOCKS_LOGIN)[number] }) {
    if (e.userId) throw new AppException("CONFLICT", "This staff member already has a login.");
    if (EMPLOYMENT_BLOCKS_LOGIN.includes(e.status)) throw new AppException("CONFLICT", "Reactivate this staff member before giving them a login.");
  }

  /** Option (b): a brand-new login with a password the admin chose. Never touches existing logins. */
  async create(p: Principal, employeeId: string, input: z.infer<typeof staffAccountSchema>) {
    const e = await this.db.run((tx) => this.load(tx, p, employeeId, "staff.manage"));
    this.assertCanOpen(e);
    const grant = await this.members.resolveGrant(p, this.grantFor(input.roleKey, e));
    const value = input.loginWith === "email" ? e.email?.toLowerCase() : e.phone;
    if (!value) throw new AppException("VALIDATION_FAILED", "Add an e-mail address to the staff profile first.", [{ path: "loginWith", message: "No e-mail on file" }]);
    const where = input.loginWith === "email" ? { email: value } : { phone: value };
    const passwordHash = await this.passwords.hash(input.password);
    await this.control.$transaction(async (tx) => {
      if (await tx.user.findUnique({ where, select: { id: true } })) {
        throw new AppException("CONFLICT", "A login with this e-mail or mobile already exists. Send an invite link instead so its owner can connect it.");
      }
      const u = await tx.user.create({ data: { ...where, fullName: e.fullName, passwordHash, mustChangePassword: input.mustChangePassword }, select: { id: true } });
      // Conditional: two admins clicking at once can't link two logins (the loser rolls back).
      const linked = await tx.employee.updateMany({ where: { id: e.id, tenantId: e.tenantId, userId: null }, data: { userId: u.id } });
      if (!linked.count) throw new AppException("CONFLICT", "This staff member already has a login.");
      const m = await tx.membership.create({ data: { tenantId: e.tenantId, userId: u.id, status: "ACTIVE", activatedAt: new Date(), createdById: p.userId }, select: { id: true } });
      await tx.membershipRole.create({ data: { tenantId: e.tenantId, membershipId: m.id, grantedById: p.userId, ...grant } });
      await tx.portalInvitation.updateMany({ where: { employeeId: e.id, tenantId: e.tenantId, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.control({ tenantId: e.tenantId, actorUserId: p.userId, action: "staff.login_created", targetType: "employee", targetId: e.id, metadata: { role: input.roleKey, loginWith: input.loginWith, mustChangePassword: input.mustChangePassword } }, tx);
    });
    return { employeeLogin: `${e.employeeNo}@${e.tenant.slug}`, identifier: value };
  }

  async resetPassword(p: Principal, employeeId: string, input: z.infer<typeof staffPasswordResetSchema>) {
    const { e, userId } = await this.db.run(async (tx) => {
      const e = await this.load(tx, p, employeeId, "staff.manage");
      if (!e.userId) throw new AppException("CONFLICT", "This staff member has no login yet.");
      const m = await this.membership(tx, e.tenantId, e.userId);
      const blocked = !m ? "This login is no longer part of your school." : this.outranked(p, m, e.userId);
      if (blocked) throw new AppException("FORBIDDEN", blocked);
      return { e, userId: e.userId };
    });
    const passwordHash = await this.passwords.hash(input.password);
    await this.control.$transaction(
      async (tx) => {
        // Re-checked inside the transaction: the person may have joined another school meanwhile.
        const blocked = await this.passwordBlock(userId, e.tenantId);
        if (blocked) throw new AppException("FORBIDDEN", blocked);
        await tx.user.updateMany({ where: { id: userId }, data: { passwordHash, mustChangePassword: input.mustChangePassword, passwordChangedAt: new Date(), failedLoginCount: 0, lockedUntil: null } });
        await tx.membership.updateMany({ where: { tenantId: e.tenantId, userId, status: "INVITED" }, data: { status: "ACTIVE", activatedAt: new Date() } });
        await tx.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: "admin_password_reset" } });
        await this.audit.control({ tenantId: e.tenantId, actorUserId: p.userId, action: "staff.password_reset", targetType: "employee", targetId: e.id, metadata: { mustChangePassword: input.mustChangePassword } }, tx);
      },
    );
    return { ok: true };
  }

  async toggle(p: Principal, employeeId: string, input: z.infer<typeof staffLoginToggleSchema>) {
    const out = await this.db.run(async (tx) => {
      const e = await this.load(tx, p, employeeId, "staff.manage");
      const m = e.userId ? await this.membership(tx, e.tenantId, e.userId) : null;
      if (!m) throw new AppException("CONFLICT", "This staff member has no login in your school.");
      const blocked = this.outranked(p, m, e.userId!);
      if (blocked) throw new AppException("FORBIDDEN", blocked);
      if (input.active && EMPLOYMENT_BLOCKS_LOGIN.includes(e.status)) throw new AppException("CONFLICT", "Set the staff member back to Active first.");
      if (m.status !== (input.active ? "SUSPENDED" : "ACTIVE")) throw new AppException("CONFLICT", input.active ? "This login isn’t suspended." : "This login isn’t active.");
      await tx.membership.update({ where: { id: m.id }, data: input.active ? { status: "ACTIVE", suspendedAt: null } : { status: "SUSPENDED", suspendedAt: new Date() }, select: { id: true } });
      await this.audit.inTenant(tx, { tenantId: e.tenantId, action: input.active ? "staff.login_reactivated" : "staff.login_suspended", targetType: "employee", targetId: e.id, metadata: { reason: input.reason } });
      return { userId: e.userId!, tenantId: e.tenantId };
    });
    if (!input.active) await this.members.revokeTenantSessions(out.userId, out.tenantId, "membership_suspended");
    return { active: input.active };
  }

  /** FR-038 / FR-087: lifecycle change with a reason; ends assignments / access as needed. */
  async setStatus(p: Principal, employeeId: string, input: z.infer<typeof employeeStatusSchema>) {
    const out = await this.db.run(async (tx) => {
      const e = await this.load(tx, p, employeeId, "staff.manage");
      if (e.status === input.status) throw new AppException("CONFLICT", "The staff member already has this status.");
      const blocksLogin = EMPLOYMENT_BLOCKS_LOGIN.includes(input.status);
      const m = e.userId ? await this.membership(tx, e.tenantId, e.userId) : null;
      if (e.userId && e.userId === p.userId) throw new AppException("FORBIDDEN", "You can’t change your own employment status.");
      const suspend = blocksLogin && m?.status === "ACTIVE";
      if (suspend) {
        const blocked = this.outranked(p, m, e.userId!);
        if (blocked) throw new AppException("FORBIDDEN", blocked);
        await tx.membership.update({ where: { id: m.id }, data: { status: "SUSPENDED", suspendedAt: new Date() }, select: { id: true } });
      }
      if (blocksLogin) await tx.portalInvitation.updateMany({ where: { employeeId, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
      let ended = 0;
      if (EMPLOYMENT_ENDED.includes(input.status) && e.teacher) {
        const today = toDate(todayIso());
        const open = { teacherId: e.teacher.id, OR: [{ effectiveTo: null }, { effectiveTo: { gt: today } }] };
        ended = (await tx.teacherAssignment.updateMany({ where: { ...open, effectiveFrom: { lte: today } }, data: { effectiveTo: today } })).count;
        // Not started yet: close them on their own first day (end may not precede start).
        for (const a of await tx.teacherAssignment.findMany({ where: { ...open, effectiveFrom: { gt: today } }, select: { id: true, effectiveFrom: true } })) {
          await tx.teacherAssignment.update({ where: { id: a.id }, data: { effectiveTo: a.effectiveFrom } });
          ended++;
        }
      }
      await tx.employee.update({ where: { id: e.id }, data: { status: input.status } });
      await this.audit.inTenant(tx, { tenantId: e.tenantId, action: "staff.status_changed", targetType: "employee", targetId: e.id, metadata: { from: e.status, to: input.status, reason: input.reason, assignmentsEnded: ended, loginSuspended: suspend } });
      return { tenantId: e.tenantId, userId: e.userId, suspend, ended };
    });
    if (out.suspend) await this.members.revokeTenantSessions(out.userId!, out.tenantId, "employment_status");
    return { status: input.status, assignmentsEnded: out.ended, loginSuspended: out.suspend };
  }
}

@ApiTags("staff")
@ApiBearerAuth()
@Controller({ path: "tenant/staff/:employeeId", version: "1" })
export class StaffAccountsController {
  constructor(private readonly accounts: StaffAccountsService) {}

  @Post("status")
  @RequirePermissions("staff.manage")
  @HttpCode(HttpStatus.OK)
  status(@CurrentPrincipal() p: Principal, @Param("employeeId", { schema: id }) e: string, @Body({ schema: employeeStatusSchema }) b: z.infer<typeof employeeStatusSchema>) {
    return this.accounts.setStatus(p, e, b);
  }

  @Get("account")
  @RequirePermissions("staff.read", "member.read")
  account(@CurrentPrincipal() p: Principal, @Param("employeeId", { schema: id }) e: string) {
    return this.accounts.account(p, e);
  }

  @Post("account/invite")
  @RequirePermissions("staff.manage", "member.invite")
  invite(@CurrentPrincipal() p: Principal, @Param("employeeId", { schema: id }) e: string, @Body({ schema: staffInviteSchema }) b: z.infer<typeof staffInviteSchema>) {
    return this.accounts.invite(p, e, b);
  }

  @Post("account")
  @RequirePermissions("staff.manage", "member.invite")
  create(@CurrentPrincipal() p: Principal, @Param("employeeId", { schema: id }) e: string, @Body({ schema: staffAccountSchema }) b: z.infer<typeof staffAccountSchema>) {
    return this.accounts.create(p, e, b);
  }

  @Post("account/reset-password")
  @RequirePermissions("staff.manage", "member.manage")
  @HttpCode(HttpStatus.OK)
  reset(@CurrentPrincipal() p: Principal, @Param("employeeId", { schema: id }) e: string, @Body({ schema: staffPasswordResetSchema }) b: z.infer<typeof staffPasswordResetSchema>) {
    return this.accounts.resetPassword(p, e, b);
  }

  @Post("account/toggle")
  @RequirePermissions("staff.manage", "member.manage")
  @HttpCode(HttpStatus.OK)
  toggle(@CurrentPrincipal() p: Principal, @Param("employeeId", { schema: id }) e: string, @Body({ schema: staffLoginToggleSchema }) b: z.infer<typeof staffLoginToggleSchema>) {
    return this.accounts.toggle(p, e, b);
  }
}
