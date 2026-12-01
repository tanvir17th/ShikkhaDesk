import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Injectable, Param, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { isPermission, studentPasswordResetSchema } from "@shikkhadesk/shared";
import { z } from "zod";
import { can, canDelegate } from "../authz/access-policy.js";
import { CurrentPrincipal, RequirePermissions } from "../authz/decorators.js";
import type { Principal } from "../authz/principal.js";
import { AppException } from "../common/app-exception.js";
import type { AppTx, ControlPrismaClient } from "../database/prisma.factory.js";
import { TenantDb } from "../database/tenant-db.service.js";
import { CONTROL_DB } from "../database/tokens.js";
import { MembershipAdminService } from "../identity/membership-admin.service.js";
import { PasswordService } from "../identity/password.service.js";
import { loadStudentFor } from "../students/student-access.js";

const id = z.uuid();
type Student = Awaited<ReturnType<typeof loadStudentFor>>;

/**
 * "Portal Login & Password" on the student profile (FR-002, FR-025). Students have no e-mail to
 * reset through, so an administrator (student.password_reset, in scope) sets a temporary
 * password — never for a login that outranks them or is also used outside this school.
 */
@Injectable()
export class StudentAccountsService {
  constructor(
    private readonly db: TenantDb,
    @Inject(CONTROL_DB) private readonly control: ControlPrismaClient,
    private readonly members: MembershipAdminService,
    private readonly passwords: PasswordService,
  ) {}

  private mayManage(p: Principal, s: Student) {
    const target = { institutionId: s.institutionId, campusId: s.enrollments[0]?.section.campusId ?? null };
    return can(p, "student.password_reset", target);
  }

  /** The login's other (staff) roles must all be ones the caller could grant. */
  private async blocked(tx: AppTx, p: Principal, s: Student): Promise<string | null> {
    if (s.userId === p.userId) return "You can’t manage your own login here.";
    const m = await tx.membership.findUnique({
      where: { tenantId_userId: { tenantId: s.tenantId, userId: s.userId! } },
      include: { roles: { include: { role: { select: { key: true, permissions: { select: { permissionKey: true } } } } } } },
    });
    if (!m) return "This login is no longer part of your school.";
    const ok = m.roles
      .filter((r) => r.role.key !== "STUDENT" && r.role.key !== "GUARDIAN")
      .every((r) => canDelegate(p, r.role.permissions.map((x) => x.permissionKey).filter(isPermission), r.scopeType === "TENANT" ? {} : { institutionId: r.institutionId, campusId: r.campusId }));
    return ok ? this.members.passwordBlock(s.userId!, s.tenantId) : "This person has roles you aren’t allowed to manage.";
  }

  async account(p: Principal, studentId: string) {
    return this.db.run(async (tx) => {
      const s = await loadStudentFor(tx, p, studentId, "student.read");
      const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: s.tenantId }, select: { slug: true } });
      const base = { studentId: s.studentNo, school: tenant.slug };
      if (!s.userId) return { ...base, status: "NOT_ACTIVATED" as const, lastLoginAt: null, mustChangePassword: false, canReset: false, blockedReason: null };
      const u = await this.control.user.findUniqueOrThrow({ where: { id: s.userId }, select: { status: true, lastLoginAt: true, mustChangePassword: true } });
      const m = await tx.membership.findUnique({ where: { tenantId_userId: { tenantId: s.tenantId, userId: s.userId } }, select: { status: true } });
      const manage = this.mayManage(p, s);
      const blockedReason = manage ? await this.blocked(tx, p, s) : null;
      return {
        ...base,
        status: u.status === "ACTIVE" && m?.status === "ACTIVE" ? ("ACTIVE" as const) : ("SUSPENDED" as const),
        lastLoginAt: manage ? (u.lastLoginAt?.toISOString() ?? null) : null,
        mustChangePassword: u.mustChangePassword,
        canReset: manage && !blockedReason,
        blockedReason,
      };
    });
  }

  async resetPassword(p: Principal, studentId: string, input: z.infer<typeof studentPasswordResetSchema>) {
    const s = await this.db.run(async (tx) => {
      const s = await loadStudentFor(tx, p, studentId, "student.read");
      if (!this.mayManage(p, s)) throw new AppException("FORBIDDEN", "You can’t reset passwords for this student.");
      if (!s.userId) throw new AppException("CONFLICT", "This student hasn’t activated their portal yet.");
      const blocked = await this.blocked(tx, p, s);
      if (blocked) throw new AppException("FORBIDDEN", blocked);
      return s;
    });
    await this.members.setPassword({
      userId: s.userId!, tenantId: s.tenantId, actorUserId: p.userId, passwordHash: await this.passwords.hash(input.password),
      mustChangePassword: input.mustChangePasswordOnNextLogin, action: "student.password_reset", targetType: "student", targetId: s.id,
    });
    return { ok: true };
  }
}

@ApiTags("students")
@ApiBearerAuth()
@Controller({ path: "tenant/students/:studentId/account", version: "1" })
export class StudentAccountsController {
  constructor(private readonly accounts: StudentAccountsService) {}

  @Get()
  @RequirePermissions("student.read")
  account(@CurrentPrincipal() p: Principal, @Param("studentId", { schema: id }) s: string) {
    return this.accounts.account(p, s);
  }

  @Post("reset-password")
  @RequirePermissions("student.password_reset")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  reset(@CurrentPrincipal() p: Principal, @Param("studentId", { schema: id }) s: string, @Body({ schema: studentPasswordResetSchema }) b: z.infer<typeof studentPasswordResetSchema>) {
    return this.accounts.resetPassword(p, s, b);
  }
}
