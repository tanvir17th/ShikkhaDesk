import { Injectable } from "@nestjs/common";
import type { AnnouncementInput, markNotificationsSchema } from "@shikkhadesk/shared";
import type { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import { can } from "../authz/access-policy.js";
import { visibleInstitutionIds } from "../authz/institution-scope.js";
import type { Principal } from "../authz/principal.js";
import { assertCan } from "../authz/scope.js";
import { AppException } from "../common/app-exception.js";
import { toDate, todayIso } from "../common/dates.js";
import { serialize } from "../common/serialize.js";
import type { AppTx } from "../database/prisma.factory.js";
import { TenantDb } from "../database/tenant-db.service.js";
import type { Prisma } from "../generated/prisma/client.js";
import { AnnouncementDeliveryService } from "./announcement-delivery.service.js";
import { NotificationsService } from "./notifications.service.js";

const PORTAL_ROLES = ["STUDENT", "GUARDIAN"];

/** FR-070 – FR-074: targeted announcements and the per-user notification centre. */
@Injectable()
export class CommunicationService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly delivery: AnnouncementDeliveryService,
  ) {}

  /** Students (and through them guardians) that an announcement targets. */
  private async targetStudents(tx: AppTx, a: { institutionId: string; classId?: string | null; sectionId?: string | null }) {
    const rows = await tx.enrollment.findMany({
      where: {
        status: "ACTIVE", academicYear: { isCurrent: true, institutionId: a.institutionId },
        ...(a.classId ? { classId: a.classId } : {}), ...(a.sectionId ? { sectionId: a.sectionId } : {}),
      },
      select: { studentId: true },
    });
    return rows.map((r) => r.studentId);
  }

  private async staffUsers(tx: AppTx) {
    const rows = await tx.membership.findMany({
      where: { status: "ACTIVE", roles: { some: { role: { key: { notIn: PORTAL_ROLES } } } } },
      select: { userId: true },
    });
    return rows.map((r) => r.userId);
  }

  async publish(p: Principal, input: AnnouncementInput) {
    assertCan(p, "communication.send", { institutionId: input.institutionId });
    if (input.audience === "STAFF" && (input.classId || input.sectionId)) throw new AppException("VALIDATION_FAILED", "Staff announcements can’t target a class.");
    const tenantId = p.tenant!.tenantId;
    const out = await this.db.run(
      async (tx) => {
        if (input.classId) {
          const c = await tx.schoolClass.findUnique({ where: { id: input.classId } });
          if (c?.institutionId !== input.institutionId) throw new AppException("VALIDATION_FAILED", "Choose a class of this institution.");
        }
        if (input.sectionId) {
          const s = await tx.section.findUnique({ where: { id: input.sectionId } });
          if (s?.classId !== input.classId) throw new AppException("VALIDATION_FAILED", "The section doesn’t belong to the class.");
        }
        const a = await tx.announcement.create({
          data: {
            tenantId, institutionId: input.institutionId, title: input.title, body: input.body, audience: input.audience,
            classId: input.classId ?? null, sectionId: input.sectionId ?? null, pinned: input.pinned,
            expiresAt: input.expiresAt ? toDate(input.expiresAt) : null, createdById: p.userId,
          },
        });
        const recipients = new Set<string>();
        if (input.audience === "STAFF" || input.audience === "EVERYONE") for (const u of await this.staffUsers(tx)) recipients.add(u);
        if (input.audience !== "STAFF") {
          const portal = await this.notifications.portalUsersFor(tx, await this.targetStudents(tx, input));
          if (input.audience !== "GUARDIANS") portal.students.forEach((u) => recipients.add(u));
          if (input.audience !== "STUDENTS") portal.guardians.forEach((u) => recipients.add(u));
        }
        recipients.delete(p.userId);
        const count = await this.notifications.notify(tx, tenantId, recipients, {
          kind: "announcement", title: input.title, body: input.body.slice(0, 280), link: `/notices/${a.id}`, announcementId: a.id,
        });
        await tx.announcement.update({ where: { id: a.id }, data: { recipients: count } });
        await this.audit.inTenant(tx, { tenantId, action: "announcement.published", targetType: "announcement", targetId: a.id, metadata: { audience: input.audience, recipients: count } });
        return { view: serialize({ ...a, recipients: count }), id: a.id, recipients: [...recipients] };
      },
      undefined,
      { timeoutMs: 30_000 },
    );
    // FR-072: SMS / push fan-out runs in the background, after the notice committed.
    await this.delivery.enqueue({ tenantId, announcementId: out.id, recipients: out.recipients });
    return out.view;
  }

  /** What THIS caller may read: managers see all; everyone else sees their audience only. */
  private async audienceFilter(tx: AppTx, p: Principal): Promise<Prisma.AnnouncementWhereInput> {
    const ids = await visibleInstitutionIds(tx, p, "communication.send");
    if (can(p, "communication.send")) return ids ? { institutionId: { in: ids } } : {};
    const or: Prisma.AnnouncementWhereInput[] = [];
    if (can(p, "dashboard.read")) or.push({ audience: { in: ["EVERYONE", "STAFF"] } });
    const enrollments = async (studentWhere: Prisma.StudentWhereInput) =>
      tx.enrollment.findMany({ where: { status: "ACTIVE", student: studentWhere }, select: { classId: true, sectionId: true, academicYear: { select: { institutionId: true } } } });
    const target = (audiences: ("EVERYONE" | "STUDENTS" | "GUARDIANS")[], es: Awaited<ReturnType<typeof enrollments>>) =>
      es.map((e) => ({
        audience: { in: audiences },
        institutionId: e.academicYear.institutionId,
        AND: [{ OR: [{ classId: null }, { classId: e.classId }] }, { OR: [{ sectionId: null }, { sectionId: e.sectionId }] }],
      }));
    if (can(p, "portal.self")) or.push(...target(["EVERYONE", "STUDENTS"], await enrollments({ userId: p.userId })));
    if (can(p, "portal.guardian")) or.push(...target(["EVERYONE", "GUARDIANS"], await enrollments({ guardians: { some: { guardian: { userId: p.userId } } } })));
    return or.length ? { OR: or } : { id: "00000000-0000-0000-0000-000000000000" };
  }

  async list(p: Principal, limit = 50) {
    return this.db.run(async (tx) => {
      const today = toDate(todayIso());
      const rows = await tx.announcement.findMany({
        where: { AND: [await this.audienceFilter(tx, p), { OR: [{ expiresAt: null }, { expiresAt: { gte: today } }] }] },
        orderBy: [{ pinned: "desc" }, { publishedAt: "desc" }],
        take: limit,
        include: { class: { select: { name: true, nameBn: true } }, section: { select: { name: true } } },
      });
      const authors = await tx.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.createdById))] } }, select: { id: true, fullName: true } });
      const name = new Map(authors.map((u) => [u.id, u.fullName]));
      const manager = can(p, "communication.send");
      return serialize(rows.map((r) => ({ ...r, authorName: name.get(r.createdById) ?? null, recipients: manager ? r.recipients : undefined })));
    });
  }

  async get(p: Principal, id: string) {
    return this.db.run(async (tx) => {
      const a = await tx.announcement.findFirst({ where: { AND: [{ id }, await this.audienceFilter(tx, p)] }, include: { class: { select: { name: true, nameBn: true } }, section: { select: { name: true } } } });
      if (!a) throw new AppException("NOT_FOUND", "Notice not found.");
      // Opening a notice marks its notification as read.
      await tx.notification.updateMany({ where: { announcementId: id, userId: p.userId, readAt: null }, data: { readAt: new Date() } });
      return serialize(a);
    });
  }

  // ── Notification centre ─────────────────────────────────────────────────────
  async notificationsFor(p: Principal, unreadOnly: boolean, limit: number) {
    return this.db.run(async (tx) => {
      // RLS already limits rows to the caller; the userId filter states the intent.
      const items = await tx.notification.findMany({ where: { userId: p.userId, ...(unreadOnly ? { readAt: null } : {}) }, orderBy: { createdAt: "desc" }, take: limit });
      const unread = await tx.notification.count({ where: { userId: p.userId, readAt: null } });
      return serialize({ unread, items });
    });
  }

  async markRead(p: Principal, input: z.infer<typeof markNotificationsSchema>) {
    return this.db.run(async (tx) => {
      const r = await tx.notification.updateMany({
        where: { userId: p.userId, readAt: null, ...(input.all ? {} : { id: { in: input.ids! } }) },
        data: { readAt: new Date() },
      });
      return { updated: r.count };
    });
  }
}
