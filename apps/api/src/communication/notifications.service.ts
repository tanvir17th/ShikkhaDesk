import { Injectable } from "@nestjs/common";
import type { AppTx } from "../database/prisma.factory.js";

export interface NotificationDraft {
  kind: string;
  title: string;
  body?: string | null;
  link?: string | null;
  announcementId?: string | null;
}

/**
 * FR-073 in-app notification fan-out. Runs inside the caller's tenant transaction, so a
 * notification exists only if the event it describes committed. Rows are readable only by
 * their recipient (RLS policy `recipient_read`).
 */
@Injectable()
export class NotificationsService {
  async notify(tx: AppTx, tenantId: string, userIds: Iterable<string>, n: NotificationDraft) {
    const ids = [...new Set(userIds)];
    if (!ids.length) return 0;
    const r = await tx.notification.createMany({
      data: ids.map((userId) => ({ tenantId, userId, kind: n.kind, title: n.title, body: n.body ?? null, link: n.link ?? null, announcementId: n.announcementId ?? null })),
      skipDuplicates: true,
    });
    return r.count;
  }

  /** Portal logins for these students: the students themselves and their linked guardians. */
  async portalUsersFor(tx: AppTx, studentIds: string[]) {
    if (!studentIds.length) return { students: [] as string[], guardians: [] as string[] };
    const students = await tx.student.findMany({ where: { id: { in: studentIds }, userId: { not: null } }, select: { userId: true } });
    const guardians = await tx.guardian.findMany({ where: { userId: { not: null }, students: { some: { studentId: { in: studentIds } } } }, select: { userId: true } });
    return { students: students.map((s) => s.userId!), guardians: guardians.map((g) => g.userId!) };
  }
}
