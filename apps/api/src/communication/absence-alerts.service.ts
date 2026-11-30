import { Injectable, Logger } from "@nestjs/common";
import type { Job } from "bullmq";
import { fromDate } from "../common/dates.js";
import type { AppTx } from "../database/prisma.factory.js";
import { TenantDb } from "../database/tenant-db.service.js";
import { JobQueue } from "../jobs/job-queue.service.js";
import { DeliveryService, type OutboundMessage } from "./delivery.service.js";
import { TenantSettingsService } from "./tenant-settings.js";

export interface AbsenceJob {
  tenantId: string;
  sessionId: string;
}

const KIND = "attendance.absent";

/**
 * FR-052 guardian absence alerts.
 *
 * Producer: AttendanceService enqueues ONE job per submitted daily roll call (job id
 * `absence-<session>`), after the submit committed, and only when the tenant policy is on.
 *
 * Worker (system actor inside that tenant, via RLS):
 *   • re-checks the policy and that the session is a SUBMITTED daily roll call;
 *   • for each ABSENT student → each LINKED guardian (student_guardians) only (FR-074):
 *       in-app notification   — UNIQUE (tenant, user, dedupe_key)   → never twice;
 *       SMS (+880-normalised), e-mail, push to each registered device — one delivery_attempts
 *       row per message, never re-sent once SENT; failures retried alone.
 * Message text names only the guardian's own child, the date and the class — nothing else.
 */
@Injectable()
export class AbsenceAlertsService {
  private readonly logger = new Logger("AbsenceAlerts");

  constructor(
    private readonly db: TenantDb,
    private readonly jobs: JobQueue,
    private readonly delivery: DeliveryService,
  ) {}

  /** Called after the roll call committed. Never throws: attendance must not fail because of alerts. */
  async enqueue(data: AbsenceJob) {
    try {
      await this.jobs.add("notifications", "absence-alert", data, { jobId: `absence-${data.sessionId}` });
      return true;
    } catch (e) {
      this.logger.error(`could not enqueue absence alerts for session ${data.sessionId}: ${(e as Error).message}`);
      return false;
    }
  }

  async process(data: AbsenceJob, job?: Job) {
    const outbound = await this.db.runAsSystem(data.tenantId, (tx) => this.plan(tx, data));
    if (!outbound) return { skipped: true };
    const failed = await this.delivery.sendAll(data.tenantId, outbound);
    // Throwing hands the job back to BullMQ for a retry with backoff — SENT rows are skipped then.
    if (failed && (job?.attemptsMade ?? 0) + 1 < (job?.opts.attempts ?? 1)) throw new Error(`${failed} delivery attempt(s) failed`);
    return { messages: outbound.length, failed };
  }

  private async plan(tx: AppTx, { tenantId, sessionId }: AbsenceJob): Promise<OutboundMessage[] | null> {
    const policy = await TenantSettingsService.read(tx, tenantId);
    if (!policy.notifyGuardianOnAbsence) return null;
    const session = await tx.attendanceSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true, status: true, subjectId: true, date: true,
        section: { select: { name: true, nameBn: true, class: { select: { name: true, nameBn: true, institution: { select: { name: true, nameBn: true } } } } } },
        records: {
          where: { status: "ABSENT" },
          select: {
            studentId: true,
            student: { select: { fullName: true, fullNameBn: true, guardians: { select: { guardian: { select: { id: true, userId: true, phone: true, email: true } } } } } },
          },
        },
      },
    });
    // Only a SUBMITTED daily roll call alerts guardians (period sessions would alert 6× a day).
    if (!session || session.status !== "SUBMITTED" || session.subjectId !== null) return null;
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { defaultLocale: true } });
    const bn = tenant?.defaultLocale !== "en";
    const date = fromDate(session.date)!;
    const cls = session.section.class;
    const school = bn && cls.institution.nameBn ? cls.institution.nameBn : cls.institution.name;

    const outbound: OutboundMessage[] = [];
    for (const r of session.records) {
      const child = bn && r.student.fullNameBn ? r.student.fullNameBn : r.student.fullName;
      const where = `${bn && cls.nameBn ? cls.nameBn : cls.name} · ${bn && session.section.nameBn ? session.section.nameBn : session.section.name}`;
      const title = bn ? `অনুপস্থিত: ${child}` : `Absent today: ${child}`;
      const text = bn
        ? `${school}: আপনার সন্তান ${child} ${date} তারিখে (${where}) অনুপস্থিত ছিল। অপ্রত্যাশিত হলে বিদ্যালয়ে যোগাযোগ করুন।`
        : `${school}: ${child} was marked absent on ${date} (${where}). Please contact the school if this is unexpected.`;
      const link = `/portal/attendance?child=${r.studentId}`;
      const eventKey = `absence:${session.id}:${r.studentId}`;
      for (const { guardian: g } of r.student.guardians) {
        const key = `${eventKey}:${g.id}`;
        const base = { tenantId, kind: KIND, userId: g.userId, title, text, link };
        if (g.userId) {
          const n = await tx.notification.createMany({
            data: [{ tenantId, userId: g.userId, kind: KIND, title, body: text, link, dedupeKey: eventKey }],
            skipDuplicates: true,
          });
          await this.delivery.record(tx, { ...base, dedupeKey: key, channel: "IN_APP" }, "in-app", null, n.count ? "SENT" : "SKIPPED", n.count ? undefined : "already notified");
        }
        for (const [channel, rawTo] of [["SMS", g.phone], ["EMAIL", g.email]] as const) {
          if (!rawTo) continue;
          const o = await this.delivery.plan(tx, { ...base, dedupeKey: key, channel, rawTo });
          if (o) outbound.push(o);
        }
        if (g.userId && policy.pushNotifications) {
          for (const d of await tx.pushDevice.findMany({ where: { userId: g.userId, revokedAt: null }, select: { id: true, token: true } })) {
            const o = await this.delivery.plan(tx, { ...base, dedupeKey: `${key}:${d.id}`, channel: "PUSH", rawTo: d.token, text: bn ? "বিস্তারিত দেখতে ট্যাপ করুন" : "Tap to see details" });
            if (o) outbound.push(o);
          }
        }
      }
    }
    return outbound;
  }
}
