import { EMPLOYEE_LOGIN } from "@shikkhadesk/shared";
import { randomUUID } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import type {
  StudentLoginInput,
  LoginInput,
  MembershipSummary,
  SessionResponse,
} from "@shikkhadesk/shared";
import { AuditService } from "../audit/audit.service.js";
import { AppException } from "../common/app-exception.js";
import { requestContext } from "../common/request-context.js";
import { ENV, type Env } from "../config/env.js";
import { CONTROL_DB } from "../database/tokens.js";
import type { ControlPrismaClient } from "../database/prisma.factory.js";
import { NotificationPort } from "./notifications.js";
import { PasswordService } from "./password.service.js";
import type { User } from "../generated/prisma/client.js";
import { TokenService } from "./token.service.js";

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
const BLOCKED_TENANT_STATUS = ["SUSPENDED", "ARCHIVED"] as const;
/** Same message for unknown account, wrong password, locked or suspended (SRS 10.1). */
const INVALID = () => new AppException("INVALID_CREDENTIALS", "The identifier or password is incorrect.");

export const SCHOOL_REQUIRED = () => new AppException("SCHOOL_REQUIRED", "More than one school uses this Student ID. Enter your school code too.", [{ path: "school", message: "Enter your school code" }]);

@Injectable()
export class AuthService {
  constructor(
    @Inject(CONTROL_DB) private readonly db: ControlPrismaClient,
    @Inject(ENV) private readonly env: Env,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationPort,
  ) {}

  // ── Login (FR-001) ─────────────────────────────────────────────────────────
  async login(input: LoginInput): Promise<SessionResponse> {
    const user = await this.authenticate(input.identifier, input.password);
    return this.startSession(user.id, input.tenantSlug, input.password);
  }

  /**
   * Password check with lockout + audit (shared by login and invitation acceptance).
   * Returns the user or throws INVALID_CREDENTIALS — never says which part was wrong.
   */
  async authenticate(identifier: string, password: string) {
    const employee = EMPLOYEE_LOGIN.exec(identifier);
    const user = employee
      ? await this.employeeUser(employee[1]!, employee[2]!)
      : await this.db.user.findUnique({ where: identifier.includes("@") ? { email: identifier } : { phone: identifier } });
    return this.verifyUser(user, password);
  }

  /** The password + lockout + audit half of authenticate(), for an already resolved user. */
  private async verifyUser(user: User | null, password: string) {
    const input = { password };
    if (!user || !user.passwordHash) {
      await this.passwords.verifyAgainstDummy(input.password);
      await this.audit.control({ tenantId: null, action: "auth.login.failed", metadata: { reason: "unknown_or_unactivated" } });
      throw INVALID();
    }

    const locked = !!user.lockedUntil && user.lockedUntil > new Date();
    const ok = await this.passwords.verify(user.passwordHash, input.password);

    if (!ok || locked || user.status !== "ACTIVE") {
      if (!ok && !locked) {
        const failed = user.failedLoginCount + 1;
        await this.db.user.updateMany({
          where: { id: user.id },
          data: {
            failedLoginCount: failed >= MAX_FAILED_ATTEMPTS ? 0 : failed,
            lockedUntil: failed >= MAX_FAILED_ATTEMPTS ? new Date(Date.now() + LOCK_MINUTES * 60_000) : user.lockedUntil,
          },
        });
      }
      await this.audit.control({
        tenantId: null,
        action: "auth.login.failed",
        actorUserId: user.id,
        metadata: { reason: locked ? "locked" : !ok ? "bad_password" : `user_${user.status.toLowerCase()}` },
      });
      throw INVALID();
    }
    return user;
  }

  /** EMP-00012@school → that school's employee's login (an alias, never a separate credential). */
  private async employeeUser(employeeNo: string, slug: string) {
    const e = await this.db.employee.findFirst({ where: { employeeNo, tenant: { slug }, userId: { not: null } }, select: { userId: true } });
    return e ? this.db.user.findUnique({ where: { id: e.userId! } }) : null;
  }

  /**
   * FR-001 — Student ID + password. The ID is unique per school, so the school code decides;
   * without one, it resolves only if exactly one school has an activated login with that ID.
   * The session is opened in that school.
   */
  async studentLogin(input: StudentLoginInput): Promise<SessionResponse> {
    const found = await this.db.student.findMany({
      where: { studentNo: input.studentId, userId: { not: null }, tenant: { status: { notIn: [...BLOCKED_TENANT_STATUS] }, ...(input.school ? { slug: input.school } : {}) } },
      select: { userId: true, tenantId: true },
      take: 2,
    });
    if (found.length > 1) throw SCHOOL_REQUIRED();
    const s = found[0];
    const user = await this.verifyUser(s ? await this.db.user.findUnique({ where: { id: s.userId! } }) : null, input.password);
    return this.startSession(user.id, s!.tenantId, input.password);
  }

  /** Own password change: the current one is required; every OTHER session ends. */
  async changePassword(userId: string, sessionId: string, tenantId: string | null, current: string, next: string) {
    const user = await this.db.user.findUniqueOrThrow({ where: { id: userId } });
    // Same lockout counter as sign-in, so a stolen session can't brute-force the password here.
    await this.verifyUser(user, current).catch(() => {
      throw new AppException("VALIDATION_FAILED", "The current password is incorrect.", [{ path: "currentPassword", message: "Incorrect" }]);
    });
    if (current === next) throw new AppException("VALIDATION_FAILED", "Choose a different password.", [{ path: "newPassword", message: "Same as the current one" }]);
    const passwordHash = await this.passwords.hash(next);
    await this.db.$transaction(async (tx) => {
      await tx.user.updateMany({ where: { id: userId }, data: { passwordHash, passwordChangedAt: new Date(), mustChangePassword: false, failedLoginCount: 0, lockedUntil: null } });
      await tx.refreshToken.updateMany({ where: { userId, revokedAt: null, familyId: { not: sessionId } }, data: { revokedAt: new Date(), revokedReason: "password_changed" } });
      await tx.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } });
      await this.audit.control({ tenantId, action: "auth.password_changed", actorUserId: userId, targetType: "user", targetId: userId }, tx);
    });
  }

  /**
   * Opens a session for an authenticated user. `tenantHint` is a slug (subdomain) or a tenant id
   * the caller has just been verified for; it is checked against active memberships.
   */
  async startSession(userId: string, tenantHint?: string, password?: string): Promise<SessionResponse> {
    const user = await this.db.user.findUniqueOrThrow({ where: { id: userId } });
    const input = { tenantSlug: tenantHint, password };
    const memberships = await this.activeMemberships(user.id);
    let activeTenantId: string | null = null;
    if (input.tenantSlug) {
      // Subdomain hint is verified, never trusted.
      const m = memberships.find((x) => x.tenantSlug === input.tenantSlug || x.tenantId === input.tenantSlug);
      if (!m) throw new AppException("MEMBERSHIP_INACTIVE", "You don’t have access to this institution.");
      activeTenantId = m.tenantId;
    } else if (memberships.length === 1) {
      activeTenantId = memberships[0]!.tenantId;
    }

    await this.db.user.updateMany({
      where: { id: user.id },
      data: {
        failedLoginCount: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
        ...(input.password && user.passwordHash && this.passwords.needsRehash(user.passwordHash) ? { passwordHash: await this.passwords.hash(input.password) } : {}),
      },
    });

    const familyId = randomUUID();
    const refresh = await this.createRefreshToken(user.id, familyId, activeTenantId);
    await this.audit.control({ tenantId: activeTenantId, action: "auth.login.succeeded", actorUserId: user.id, metadata: { sessionId: familyId } });
    return this.session(user.id, familyId, activeTenantId, refresh, memberships);
  }

  // ── Tenant switching (FR-006) ──────────────────────────────────────────────
  async switchTenant(userId: string, sessionId: string, tenantId: string): Promise<SessionResponse> {
    const memberships = await this.activeMemberships(userId);
    if (!memberships.some((m) => m.tenantId === tenantId)) {
      await this.audit.control({ tenantId: null, action: "auth.tenant_switch.denied", actorUserId: userId, metadata: { requestedTenantId: tenantId } });
      // Same answer whether the tenant doesn't exist or the user isn't a member.
      throw new AppException("MEMBERSHIP_INACTIVE", "You don’t have access to this institution.");
    }
    // Rotate the refresh token so the new tenant binding is a fresh credential.
    const current = await this.db.refreshToken.findFirst({
      where: { familyId: sessionId, userId, revokedAt: null, expiresAt: { gt: new Date() } },
    });
    if (!current) throw new AppException("TOKEN_REVOKED", "Your session has ended. Please sign in again.");
    const refresh = await this.rotate(current.id, userId, sessionId, tenantId);
    await this.audit.control({ tenantId, action: "auth.tenant_switched", actorUserId: userId, metadata: { sessionId } });
    return this.session(userId, sessionId, tenantId, refresh, memberships);
  }

  // ── Refresh with rotation + reuse detection (FR-008) ───────────────────────
  async refresh(rawToken: string): Promise<SessionResponse> {
    const hash = TokenService.hash(rawToken);
    const stored = await this.db.refreshToken.findUnique({ where: { tokenHash: hash } });
    if (!stored) throw new AppException("TOKEN_REVOKED", "Your session has ended. Please sign in again.");

    if (stored.revokedAt) {
      if (stored.revokedReason === "rotated") {
        // A rotated token was replayed: assume theft and kill the whole session family.
        await this.revokeFamily(stored.familyId, "reuse_detected");
        await this.audit.control({
          tenantId: null,
          action: "auth.refresh.reuse_detected",
          actorUserId: stored.userId,
          metadata: { sessionId: stored.familyId },
        });
      }
      throw new AppException("TOKEN_REVOKED", "Your session has ended. Please sign in again.");
    }
    if (stored.expiresAt <= new Date()) throw new AppException("TOKEN_EXPIRED", "Your session expired. Please sign in again.");

    const user = await this.db.user.findUnique({ where: { id: stored.userId }, select: { status: true } });
    if (user?.status !== "ACTIVE") {
      await this.revokeFamily(stored.familyId, "user_inactive");
      throw new AppException("TOKEN_REVOKED", "Your session has ended. Please sign in again.");
    }

    const memberships = await this.activeMemberships(stored.userId);
    const tenantId = stored.activeTenantId && memberships.some((m) => m.tenantId === stored.activeTenantId) ? stored.activeTenantId : null;
    const refresh = await this.rotate(stored.id, stored.userId, stored.familyId, tenantId);
    return this.session(stored.userId, stored.familyId, tenantId, refresh, memberships);
  }

  async logout(userId: string, sessionId: string) {
    await this.revokeFamily(sessionId, "logout", userId);
    await this.audit.control({ tenantId: null, action: "auth.logout", actorUserId: userId, metadata: { sessionId } });
  }

  async logoutAll(userId: string) {
    await this.db.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: "logout_all" } });
    await this.audit.control({ tenantId: null, action: "auth.logout_all", actorUserId: userId });
  }

  // ── Password reset (FR-002) ────────────────────────────────────────────────
  async requestPasswordReset(identifier: string) {
    const where = identifier.includes("@") ? { email: identifier } : { phone: identifier };
    const user = await this.db.user.findUnique({ where, select: { id: true, status: true } });
    if (!user || user.status !== "ACTIVE") return; // identical response either way

    const { token, hash } = this.tokens.newOpaqueToken();
    await this.db.$transaction([
      // Only the newest link works.
      this.db.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } }),
      this.db.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: hash,
          expiresAt: new Date(Date.now() + this.env.PASSWORD_RESET_TTL_MINUTES * 60_000),
          requestedIp: requestContext.get()?.ip ?? null,
        },
      }),
    ]);
    await this.notifications.send({ to: identifier, template: "password-reset", variables: { token } });
    await this.audit.control({ tenantId: null, action: "auth.password_reset.requested", actorUserId: user.id });
  }

  async confirmPasswordReset(rawToken: string, newPassword: string) {
    const hash = TokenService.hash(rawToken);
    const row = await this.db.passwordResetToken.findUnique({ where: { tokenHash: hash } });
    const invalid = () => new AppException("TOKEN_EXPIRED", "This reset link is invalid or has expired.");
    if (!row || row.usedAt || row.expiresAt <= new Date()) throw invalid();

    const passwordHash = await this.passwords.hash(newPassword);
    await this.db.$transaction(async (tx) => {
      // Single use, even under concurrent submissions.
      const consumed = await tx.passwordResetToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
      if (consumed.count !== 1) throw invalid();
      await tx.user.updateMany({
        where: { id: row.userId },
        data: { passwordHash, passwordChangedAt: new Date(), mustChangePassword: false, failedLoginCount: 0, lockedUntil: null },
      });
      await tx.refreshToken.updateMany({ where: { userId: row.userId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: "password_reset" } });
      await this.audit.control({ tenantId: null, action: "auth.password_reset.completed", actorUserId: row.userId }, tx);
    });
  }

  async me(userId: string, tenantId: string | null) {
    const memberships = await this.activeMemberships(userId);
    const user = await this.db.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, fullName: true, email: true, phone: true, platformRoles: { where: { revokedAt: null }, select: { role: true } } } });
    return {
      user: { id: user.id, fullName: user.fullName, email: user.email, phone: user.phone },
      activeTenantId: tenantId,
      memberships,
      platformRoles: user.platformRoles.map((r) => r.role),
    };
  }

  // ── internals ──────────────────────────────────────────────────────────────
  private async activeMemberships(userId: string): Promise<MembershipSummary[]> {
    const rows = await this.db.membership.findMany({
      where: { userId, status: "ACTIVE", tenant: { status: { notIn: [...BLOCKED_TENANT_STATUS] } } },
      select: {
        id: true,
        status: true,
        tenant: { select: { id: true, slug: true, name: true } },
        roles: { select: { scopeType: true, institutionId: true, campusId: true, role: { select: { key: true } } } },
      },
      orderBy: { tenant: { name: "asc" } },
    });
    return rows.map((m) => ({
      membershipId: m.id,
      tenantId: m.tenant.id,
      tenantSlug: m.tenant.slug,
      tenantName: m.tenant.name,
      status: m.status,
      roles: m.roles.map((r) => ({ roleKey: r.role.key as never, scopeType: r.scopeType, institutionId: r.institutionId, campusId: r.campusId })),
    }));
  }

  private async createRefreshToken(userId: string, familyId: string, activeTenantId: string | null) {
    const { token, hash } = this.tokens.newOpaqueToken();
    const ctx = requestContext.get();
    const expiresAt = this.tokens.refreshExpiry();
    await this.db.refreshToken.create({
      data: { userId, familyId, tokenHash: hash, activeTenantId, expiresAt, userAgent: ctx?.userAgent, ipAddress: ctx?.ip },
      select: { id: true },
    });
    return { token, expiresAt };
  }

  /** Atomically retire `oldId` and issue its successor in the same family. */
  private async rotate(oldId: string, userId: string, familyId: string, activeTenantId: string | null) {
    const { token, hash } = this.tokens.newOpaqueToken();
    const ctx = requestContext.get();
    const expiresAt = this.tokens.refreshExpiry();
    await this.db.$transaction(async (tx) => {
      const next = await tx.refreshToken.create({
        data: { userId, familyId, tokenHash: hash, activeTenantId, expiresAt, userAgent: ctx?.userAgent, ipAddress: ctx?.ip },
        select: { id: true },
      });
      const retired = await tx.refreshToken.updateMany({
        where: { id: oldId, revokedAt: null },
        data: { revokedAt: new Date(), revokedReason: "rotated", replacedById: next.id },
      });
      // Lost a race with a concurrent refresh of the same token: fail closed.
      if (retired.count !== 1) throw new AppException("TOKEN_REVOKED", "Your session has ended. Please sign in again.");
    });
    return { token, expiresAt };
  }

  private async revokeFamily(familyId: string, reason: string, userId?: string) {
    await this.db.refreshToken.updateMany({
      where: { familyId, revokedAt: null, ...(userId ? { userId } : {}) },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
  }

  private async session(
    userId: string,
    sessionId: string,
    tenantId: string | null,
    refresh: { token: string; expiresAt: Date },
    memberships: MembershipSummary[],
  ): Promise<SessionResponse> {
    const access = await this.tokens.issueAccess({ sub: userId, sid: sessionId, tid: tenantId });
    const me = await this.me(userId, tenantId);
    return {
      accessToken: access.token,
      accessTokenExpiresAt: access.expiresAt.toISOString(),
      refreshToken: refresh.token,
      refreshTokenExpiresAt: refresh.expiresAt.toISOString(),
      user: me.user,
      activeTenantId: tenantId,
      memberships,
      platformRoles: me.platformRoles,
    };
  }
}
