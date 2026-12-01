import { createHash, randomBytes } from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { EMPLOYMENT_BLOCKS_LOGIN, normalizeName, STAFF_LOGIN_ROLES, type StudentActivateInput, type AcceptInvitationInput, type StaffLoginRole } from "@shikkhadesk/shared";
import { AuditService } from "../audit/audit.service.js";
import { can } from "../authz/access-policy.js";
import type { Principal } from "../authz/principal.js";
import { AppException } from "../common/app-exception.js";
import { serialize } from "../common/serialize.js";
import { NotificationChannels, maskDestination } from "../communication/channels.js";
import { ENV, type Env } from "../config/env.js";
import type { AppTx, ControlPrismaClient } from "../database/prisma.factory.js";
import { TenantDb } from "../database/tenant-db.service.js";
import { CONTROL_DB } from "../database/tokens.js";
import { AuthService, SCHOOL_REQUIRED } from "../identity/auth.service.js";
import { PasswordService } from "../identity/password.service.js";
import { loadStudentFor } from "../students/student-access.js";

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
const INVALID_LINK = () => new AppException("NOT_FOUND", "This invitation link isn’t valid.");
const NO_MATCH = () => new AppException("INVALID_CREDENTIALS", "The full name and Student ID don’t match our records. Check them with your school office.");
const ACTIVATION_ATTEMPTS = 5;
const ACTIVATION_WINDOW_MIN = 15;
const STUDENT_SELECT = { id: true, tenantId: true, institutionId: true, studentNo: true, fullName: true, fullNameBn: true, status: true, userId: true } as const;
type ActivatingStudent = { id: string; tenantId: string; institutionId: string; studentNo: string; fullName: string; fullNameBn: string | null; status: string; userId: string | null };
/** "Mahin Ahmed" → "Mahin A." — enough to recognise, not enough to leak a full name. */
const shortName = (full: string) => {
  const [first, ...rest] = full.trim().split(/\s+/);
  return rest.length ? `${first} ${rest[rest.length - 1]!.charAt(0)}.` : first!;
};

/**
 * FR-003 / FR-029 / FR-030 — self-service portal onboarding.
 *
 * Staff (student.manage, in scope) create a single-use invitation for a Student or Guardian
 * record that has no login yet. The 256-bit token is returned ONCE (link / code); only its
 * SHA-256 is stored, so a database leak can't be replayed. A new invitation revokes older open
 * ones for the same record. Accepting:
 *   • register a new login, or sign in with an existing one (password checked with the normal
 *     lockout rules);
 *   • in ONE transaction: claim the invitation (conditional UPDATE → single use even under
 *     concurrency), link user_id on the record, ensure an ACTIVE membership + STUDENT / GUARDIAN
 *     role in that tenant only, audit;
 *   • then start a session scoped to that tenant.
 * Expired, used, revoked and unknown tokens all fail closed.
 */
@Injectable()
export class InvitationsService {
  private readonly logger = new Logger("Invitations");

  constructor(
    private readonly db: TenantDb,
    @Inject(CONTROL_DB) private readonly control: ControlPrismaClient,
    private readonly auth: AuthService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
    private readonly channels: NotificationChannels,
    @Inject(ENV) private readonly env: Env,
  ) {}

  // ── Staff side ──────────────────────────────────────────────────────────────
  /** Guardians are reached through a linked student the caller may manage. */
  private async guardianFor(tx: AppTx, p: Principal, guardianId: string) {
    const g = await tx.guardian.findUnique({ where: { id: guardianId }, include: { students: { select: { studentId: true } } } });
    if (!g) throw new AppException("NOT_FOUND", "Guardian not found.");
    for (const s of g.students) {
      try {
        await loadStudentFor(tx, p, s.studentId, "student.manage");
        return g;
      } catch {
        /* try the next child */
      }
    }
    throw new AppException("NOT_FOUND", "Guardian not found.");
  }

  async create(p: Principal, target: { studentId?: string; guardianId?: string }, opts: { sendEmail: boolean; expiresInDays: number }) {
    const token = randomBytes(32).toString("base64url");
    const out = await this.db.run(async (tx) => {
      let kind: "STUDENT" | "GUARDIAN";
      let email: string | null = null;
      let name: string;
      if (target.studentId) {
        const s = await loadStudentFor(tx, p, target.studentId, "student.manage");
        if (s.userId) throw new AppException("CONFLICT", "This student already has a portal login.");
        kind = "STUDENT";
        email = s.email ?? null;
        name = s.fullName;
      } else {
        const g = await this.guardianFor(tx, p, target.guardianId!);
        if (g.userId) throw new AppException("CONFLICT", "This guardian already has a portal login.");
        kind = "GUARDIAN";
        email = g.email;
        name = g.fullName;
      }
      const tenantId = p.tenant!.tenantId;
      const now = new Date();
      // One open invitation per record: older links stop working.
      await tx.portalInvitation.updateMany({
        where: { ...(kind === "STUDENT" ? { studentId: target.studentId } : { guardianId: target.guardianId }), usedAt: null, revokedAt: null },
        data: { revokedAt: now },
      });
      const sendTo = opts.sendEmail && email ? email : null;
      const inv = await tx.portalInvitation.create({
        data: {
          tenantId, kind, studentId: target.studentId ?? null, guardianId: target.guardianId ?? null, tokenHash: sha256(token),
          sentTo: sendTo ? maskDestination(sendTo) : null, expiresAt: new Date(now.getTime() + opts.expiresInDays * 86_400_000), createdById: p.userId,
        },
      });
      await this.audit.inTenant(tx, {
        tenantId, action: "portal.invitation_created", targetType: kind === "STUDENT" ? "student" : "guardian", targetId: target.studentId ?? target.guardianId,
        metadata: { invitationId: inv.id, expiresAt: inv.expiresAt.toISOString(), emailed: !!sendTo },
      });
      return { inv, sendTo, name };
    });
    const url = `${this.env.PUBLIC_APP_URL}/accept-invite?token=${token}`;
    let emailed = false;
    if (out.sendTo) {
      const email = this.channels.get("EMAIL");
      try {
        await email?.send({ to: out.sendTo, title: "Your ShikkhaDesk portal invitation", text: `Hello ${out.name}, open this link to set up your portal login (valid until ${out.inv.expiresAt.toISOString().slice(0, 10)}): ${url}`, link: url });
        emailed = !!email;
      } catch (e) {
        this.logger.warn(`invitation e-mail failed: ${(e as Error).message}`);
      }
    }
    // The token/URL is shown exactly once; it can't be recovered later (only its hash is stored).
    return { id: out.inv.id, kind: out.inv.kind, url, code: token, expiresAt: out.inv.expiresAt.toISOString(), emailed };
  }

  /** FR-039: staff invitation. Scope + role delegation are checked by the caller (staff accounts). */
  async createForEmployee(p: Principal, e: { id: string; tenantId: string; fullName: string; email: string | null; roleKey: string }, opts: { sendEmail: boolean; expiresInDays: number }) {
    const token = randomBytes(32).toString("base64url");
    const sendTo = opts.sendEmail ? e.email : null;
    const inv = await this.db.run(async (tx) => {
      const now = new Date();
      await tx.portalInvitation.updateMany({ where: { employeeId: e.id, usedAt: null, revokedAt: null }, data: { revokedAt: now } });
      const row = await tx.portalInvitation.create({
        data: { tenantId: e.tenantId, kind: "EMPLOYEE", employeeId: e.id, roleKey: e.roleKey, tokenHash: sha256(token), sentTo: sendTo ? maskDestination(sendTo) : null, expiresAt: new Date(now.getTime() + opts.expiresInDays * 86_400_000), createdById: p.userId },
      });
      await this.audit.inTenant(tx, { tenantId: e.tenantId, action: "portal.invitation_created", targetType: "employee", targetId: e.id, metadata: { invitationId: row.id, role: e.roleKey, emailed: !!sendTo } });
      return row;
    });
    const url = `${this.env.PUBLIC_APP_URL}/accept-invite?token=${token}`;
    const emailed = await this.email(sendTo, e.fullName, url, inv.expiresAt);
    return { id: inv.id, kind: inv.kind, url, code: token, expiresAt: inv.expiresAt.toISOString(), emailed };
  }

  private async email(to: string | null, name: string, url: string, expiresAt: Date) {
    if (!to) return false;
    const email = this.channels.get("EMAIL");
    try {
      await email?.send({ to, title: "Your ShikkhaDesk invitation", text: `Hello ${name}, open this link to set up your login (valid until ${expiresAt.toISOString().slice(0, 10)}): ${url}`, link: url });
      return !!email;
    } catch (err) {
      this.logger.warn(`invitation e-mail failed: ${(err as Error).message}`);
      return false;
    }
  }

  /** Portal-login status of a student and their guardians, with open invitations. */
  async access(p: Principal, studentId: string) {
    return this.db.run(async (tx) => {
      const s = await loadStudentFor(tx, p, studentId, "student.read");
      const guardians = await tx.studentGuardian.findMany({ where: { studentId }, include: { guardian: { select: { id: true, fullName: true, fullNameBn: true, phone: true, email: true, userId: true } } } });
      const invitations = await tx.portalInvitation.findMany({
        where: { OR: [{ studentId }, { guardianId: { in: guardians.map((g) => g.guardianId) } }] },
        orderBy: { createdAt: "desc" },
        select: { id: true, kind: true, studentId: true, guardianId: true, sentTo: true, expiresAt: true, usedAt: true, revokedAt: true, createdAt: true },
      });
      const now = new Date();
      const state = (i: (typeof invitations)[number]) => (i.usedAt ? "USED" : i.revokedAt ? "REVOKED" : i.expiresAt <= now ? "EXPIRED" : "OPEN");
      const latest = (pred: (i: (typeof invitations)[number]) => boolean) => {
        const i = invitations.find(pred);
        return i ? serialize({ id: i.id, status: state(i), sentTo: i.sentTo, expiresAt: i.expiresAt, usedAt: i.usedAt, createdAt: i.createdAt }) : null;
      };
      return {
        student: { id: s.id, fullName: s.fullName, hasLogin: !!s.userId, invitation: latest((i) => i.studentId === studentId) },
        guardians: guardians.map((g) => ({
          id: g.guardian.id, fullName: g.guardian.fullName, fullNameBn: g.guardian.fullNameBn, relationship: g.relationship, phone: g.guardian.phone,
          hasEmail: !!g.guardian.email, hasLogin: !!g.guardian.userId, invitation: latest((i) => i.guardianId === g.guardian.id),
        })),
      };
    });
  }

  async revoke(p: Principal, id: string) {
    return this.db.run(async (tx) => {
      const inv = await tx.portalInvitation.findUnique({ where: { id } });
      if (!inv) throw new AppException("NOT_FOUND", "Invitation not found.");
      if (inv.studentId) await loadStudentFor(tx, p, inv.studentId, "student.manage");
      else if (inv.guardianId) await this.guardianFor(tx, p, inv.guardianId);
      else {
        const e = await tx.employee.findUniqueOrThrow({ where: { id: inv.employeeId! }, include: { campus: { select: { institutionId: true } } } });
        if (!can(p, "staff.manage", { institutionId: e.campus.institutionId, campusId: e.campusId })) throw new AppException("NOT_FOUND", "Invitation not found.");
      }
      if (inv.usedAt || inv.revokedAt) throw new AppException("CONFLICT", "This invitation was already used or revoked.");
      await tx.portalInvitation.update({ where: { id }, data: { revokedAt: new Date() } });
      await this.audit.inTenant(tx, { tenantId: inv.tenantId, action: "portal.invitation_revoked", targetType: "portal_invitation", targetId: id });
      return { revoked: true };
    });
  }

  // ── Public side ─────────────────────────────────────────────────────────────
  private async load(token: string) {
    const inv = await this.control.portalInvitation.findUnique({
      where: { tokenHash: sha256(token) },
      select: { id: true, tenantId: true, kind: true, studentId: true, guardianId: true, employeeId: true, roleKey: true, expiresAt: true, usedAt: true, revokedAt: true, tenant: { select: { name: true, slug: true, status: true } } },
    });
    if (!inv) throw INVALID_LINK();
    return inv;
  }

  private status(inv: { usedAt: Date | null; revokedAt: Date | null; expiresAt: Date }) {
    return inv.usedAt ? "USED" : inv.revokedAt ? "REVOKED" : inv.expiresAt <= new Date() ? "EXPIRED" : "VALID";
  }

  /** What the onboarding page shows before anyone types a password. Minimal, masked. */
  async preview(token: string) {
    const inv = await this.load(token);
    const status = this.status(inv);
    let name = "";
    let suggested: string | null = null;
    let children: string[] = [];
    if (status === "VALID") {
      if (inv.studentId) {
        // The student proves who they are by typing the name, so the page must not hint at it.
      } else if (inv.employeeId) {
        const e = await this.control.employee.findUnique({ where: { id: inv.employeeId }, select: { fullName: true } });
        name = shortName(e?.fullName ?? "");
      } else {
        const g = await this.control.guardian.findUnique({ where: { id: inv.guardianId! }, select: { fullName: true, phone: true } });
        name = shortName(g?.fullName ?? "");
        suggested = g?.phone ?? null;
        const links = await this.control.studentGuardian.findMany({ where: { guardianId: inv.guardianId! }, select: { studentId: true } });
        children = (await this.control.student.findMany({ where: { id: { in: links.map((l) => l.studentId) } }, select: { fullName: true } })).map((c) => shortName(c.fullName));
      }
    }
    return { status, kind: inv.kind, school: inv.tenant.name, name, children, suggestedIdentifier: suggested, expiresAt: inv.expiresAt.toISOString() };
  }

  async accept(token: string, input: AcceptInvitationInput) {
    const inv = await this.load(token);
    const status = this.status(inv);
    if (status !== "VALID") throw new AppException("CONFLICT", status === "EXPIRED" ? "This invitation has expired. Ask the school for a new link." : "This invitation was already used or was cancelled.");
    if (inv.tenant.status === "SUSPENDED" || inv.tenant.status === "ARCHIVED") throw new AppException("FORBIDDEN", "This school’s account is not active.");

    if (inv.kind === "STUDENT") {
      if (input.mode !== "student") throw new AppException("VALIDATION_FAILED", "Students activate with their full name and Student ID.", [{ path: "studentId", message: "Required" }]);
      const passwordHash = await this.passwords.hash(input.password);
      const s = await this.control.student.findUnique({ where: { id: inv.studentId! }, select: STUDENT_SELECT });
      await this.verifyIdentity(s, input);
      if (s!.userId) throw new AppException("CONFLICT", "This student already has a portal login.");
      const userId = await this.control.$transaction((tx) => this.openStudentLogin(tx, s!, passwordHash, inv.id));
      return this.auth.startSession(userId, inv.tenantId);
    }
    if (input.mode === "student") throw new AppException("VALIDATION_FAILED", "This invitation isn’t for a student.");

    // Existing account: verify the password BEFORE touching anything (normal lockout applies).
    const existing = input.mode === "signin" ? await this.auth.authenticate(input.identifier, input.password) : null;
    const passwordHash = input.mode === "register" ? await this.passwords.hash(input.password) : null;

    const userId = await this.control.$transaction(async (tx) => {
      let user = existing;
      if (input.mode === "register") {
        const where = input.identifier.includes("@") ? { email: input.identifier } : { phone: input.identifier };
        if (await tx.user.findUnique({ where, select: { id: true } })) {
          throw new AppException("CONFLICT", "An account already uses this email or mobile number — choose “I already have an account”.");
        }
        user = await tx.user.create({ data: { ...where, fullName: input.fullName, passwordHash: passwordHash! } });
      }
      if (!user || user.status !== "ACTIVE") throw new AppException("FORBIDDEN", "This account is not active.");

      // Single use, race-safe: only one transaction can flip used_at from NULL.
      const claimed = await tx.portalInvitation.updateMany({
        where: { id: inv.id, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date(), usedById: user.id },
      });
      if (!claimed.count) throw new AppException("CONFLICT", "This invitation was already used or was cancelled.");

      let institutionId: string;
      let campusId: string | null = null;
      if (inv.kind === "EMPLOYEE") {
        const e = await tx.employee.findUnique({ where: { id: inv.employeeId! }, select: { campusId: true, status: true, campus: { select: { institutionId: true } } } });
        if (!e) throw INVALID_LINK();
        if (EMPLOYMENT_BLOCKS_LOGIN.includes(e.status)) throw new AppException("CONFLICT", "This staff record is not active. Please contact the school office.");
        if (await tx.employee.findFirst({ where: { tenantId: inv.tenantId, userId: user.id }, select: { id: true } })) {
          throw new AppException("CONFLICT", "This account is already linked to another staff record at this school.");
        }
        const linked = await tx.employee.updateMany({ where: { id: inv.employeeId!, userId: null }, data: { userId: user.id } });
        if (!linked.count) throw new AppException("CONFLICT", "This staff member already has a login.");
        institutionId = e.campus.institutionId;
        if (STAFF_LOGIN_ROLES[inv.roleKey as StaffLoginRole] === "CAMPUS") campusId = e.campusId;
      } else {
        if (await tx.guardian.findFirst({ where: { tenantId: inv.tenantId, userId: user.id }, select: { id: true } })) {
          throw new AppException("CONFLICT", "This account is already linked to another guardian record at this school.");
        }
        const linked = await tx.guardian.updateMany({ where: { id: inv.guardianId!, userId: null }, data: { userId: user.id } });
        if (!linked.count) throw new AppException("CONFLICT", "This guardian already has a portal login.");
        const child = await tx.studentGuardian.findFirst({ where: { guardianId: inv.guardianId! }, select: { studentId: true } });
        const s = child ? await tx.student.findUnique({ where: { id: child.studentId }, select: { institutionId: true } }) : null;
        if (!s) throw new AppException("CONFLICT", "This guardian isn’t linked to any student yet.");
        institutionId = s.institutionId;
      }

      // Membership in THIS tenant only, with exactly the portal role.
      let m = await tx.membership.findUnique({ where: { tenantId_userId: { tenantId: inv.tenantId, userId: user.id } } });
      if (m && m.status !== "ACTIVE") throw new AppException("FORBIDDEN", "Your access to this school is suspended. Please contact the school office.");
      m ??= await tx.membership.create({ data: { tenantId: inv.tenantId, userId: user.id, status: "ACTIVE", activatedAt: new Date() } });
      const role = await tx.role.findFirstOrThrow({ where: { tenantId: inv.tenantId, key: inv.kind === "EMPLOYEE" ? inv.roleKey! : "GUARDIAN" } });
      if (!(await tx.membershipRole.findFirst({ where: { membershipId: m.id, roleId: role.id, ...(inv.kind === "EMPLOYEE" ? { institutionId, campusId } : {}) } }))) {
        await tx.membershipRole.create({ data: { tenantId: inv.tenantId, membershipId: m.id, roleId: role.id, scopeType: campusId ? "CAMPUS" : "INSTITUTION", institutionId, campusId } });
      }
      await this.audit.control(
        {
          tenantId: inv.tenantId, action: "portal.invitation_accepted", actorUserId: user.id, targetType: inv.kind.toLowerCase(),
          targetId: inv.guardianId ?? inv.employeeId!, metadata: { invitationId: inv.id, mode: input.mode, newAccount: input.mode === "register" },
        },
        tx,
      );
      return user.id;
    });
    return this.auth.startSession(userId, inv.tenantId);
  }

  // ── Students: Full Name + Student ID, no e-mail or mobile (FR-002, FR-025) ──────
  /** Activation from the sign-in page, without an invitation link. */
  async activateStudent(input: StudentActivateInput) {
    const passwordHash = await this.passwords.hash(input.password); // first, so timing says nothing
    const found = await this.control.student.findMany({
      where: { studentNo: input.studentId, tenant: { status: { notIn: ["SUSPENDED", "ARCHIVED"] }, ...(input.school ? { slug: input.school } : {}) } },
      select: STUDENT_SELECT,
      take: 2,
    });
    if (found.length > 1) throw SCHOOL_REQUIRED();
    const s = found[0] ?? null;
    await this.verifyIdentity(s, input);
    // Only said to someone who already gave the right name.
    if (s!.userId) throw new AppException("CONFLICT", "This portal login is already active. Sign in with your Student ID, or ask the school office to reset the password.");
    if (s!.status !== "ACTIVE") throw new AppException("CONFLICT", "This student record isn’t active. Please contact the school office.");
    const userId = await this.control.$transaction((tx) => this.openStudentLogin(tx, s!, passwordHash, null));
    return this.auth.startSession(userId, s!.tenantId);
  }

  /**
   * Strict match against the registered record (English or Bangla name). Wrong, unknown and
   * throttled all give the same answer; failures are audited and capped per student, not just per IP.
   */
  private async verifyIdentity(s: ActivatingStudent | null, input: { fullName: string; studentId: string }) {
    const name = normalizeName(input.fullName);
    const throttled = s && (await this.control.auditLog.count({
      where: { tenantId: s.tenantId, action: "portal.activation_failed", targetId: s.id, occurredAt: { gt: new Date(Date.now() - ACTIVATION_WINDOW_MIN * 60_000) } },
    })) >= ACTIVATION_ATTEMPTS;
    if (s && !throttled && s.studentNo === input.studentId && [s.fullName, s.fullNameBn].some((n) => n && normalizeName(n) === name)) return;
    if (s && !throttled) await this.audit.control({ tenantId: s.tenantId, action: "portal.activation_failed", targetType: "student", targetId: s.id });
    throw NO_MATCH();
  }

  /** One transaction: login + link + STUDENT membership; every other open invitation dies. */
  private async openStudentLogin(tx: Parameters<Parameters<ControlPrismaClient["$transaction"]>[0]>[0], s: ActivatingStudent, passwordHash: string, invitationId: string | null) {
    const now = new Date();
    // Lock the row first: of two simultaneous activations the loser waits here, then sees the link.
    await tx.student.updateMany({ where: { id: s.id, userId: null }, data: { userId: null } });
    if ((await tx.student.findUniqueOrThrow({ where: { id: s.id }, select: { userId: true } })).userId) throw new AppException("CONFLICT", "This student already has a portal login.");
    const user = await tx.user.create({ data: { username: `student:${s.id}`, fullName: s.fullName, passwordHash, passwordChangedAt: now }, select: { id: true } });
    if (invitationId) {
      const claimed = await tx.portalInvitation.updateMany({ where: { id: invitationId, usedAt: null, revokedAt: null, expiresAt: { gt: now } }, data: { usedAt: now, usedById: user.id } });
      if (!claimed.count) throw new AppException("CONFLICT", "This invitation was already used or was cancelled.");
    }
    await tx.portalInvitation.updateMany({ where: { studentId: s.id, usedAt: null, revokedAt: null }, data: { revokedAt: now } });
    await tx.student.updateMany({ where: { id: s.id, userId: null }, data: { userId: user.id } });
    const m = await tx.membership.create({ data: { tenantId: s.tenantId, userId: user.id, status: "ACTIVE", activatedAt: now }, select: { id: true } });
    const role = await tx.role.findFirstOrThrow({ where: { tenantId: s.tenantId, key: "STUDENT" }, select: { id: true } });
    await tx.membershipRole.create({ data: { tenantId: s.tenantId, membershipId: m.id, roleId: role.id, scopeType: "INSTITUTION", institutionId: s.institutionId } });
    await this.audit.control(
      { tenantId: s.tenantId, action: invitationId ? "portal.invitation_accepted" : "portal.student_activated", actorUserId: user.id, targetType: "student", targetId: s.id, metadata: invitationId ? { invitationId, mode: "student", newAccount: true } : { method: "name_and_student_id" } },
      tx,
    );
    return user.id;
  }
}
