import { Injectable, Logger } from "@nestjs/common";
import type { Job } from "bullmq";
import { fromDate } from "../common/dates.js";
import type { AppTx } from "../database/prisma.factory.js";
import { TenantDb } from "../database/tenant-db.service.js";
import type { DeliveryChannel } from "../generated/prisma/client.js";
import { JobQueue } from "../jobs/job-queue.service.js";
import { maskDestination, Messaging, type MessageProvider } from "./messaging.js";

export interface AbsenceJob {
  tenantId: string;
  sessionId: string;
}

interface Outbound {
  attemptId: string;
  channel: "SMS" | "EMAIL";
  to: string;
  subject: string;
  text: string;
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
 *       SMS / e-mail attempt  — UNIQUE (tenant, dedupe_key, channel) → never twice once SENT;
 *   • failed sends stay FAILED with the error and are retried by BullMQ with backoff;
 *     SENT rows are skipped on every retry, so a retry never re-sends what already went out.
 * Message text names only the guardian's own child, the date and the class — nothing else.
 */
@Injectable()
export class AbsenceAlertsService {
  private readonly logger = new Logger("AbsenceAlerts");

  constructor(
    private readonly db: TenantDb,
    private readonly jobs: JobQueue,
    private readonly messaging: Messaging,
  ) {
    jobs.register<AbsenceJob>("notifications", (job) => this.process(job.data, job), 4);
  }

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
    let failed = 0;
    for (const o of outbound) {
      const provider: MessageProvider | null = o.channel === "SMS" ? this.messaging.sms : this.messaging.email;
      try {
        if (!provider) throw new Error(`${o.channel} provider disabled`);
        const r = await provider.send({ to: o.to, subject: o.subject, text: o.text });
        await this.db.runAsSystem(data.tenantId, (tx) =>
          tx.deliveryAttempt.update({ where: { id: o.attemptId }, data: { status: "SENT", attempts: { increment: 1 }, providerMessageId: r.providerMessageId, lastError: null } }),
        );
      } catch (e) {
        failed++;
        await this.db.runAsSystem(data.tenantId, (tx) =>
          tx.deliveryAttempt.update({ where: { id: o.attemptId }, data: { status: "FAILED", attempts: { increment: 1 }, lastError: (e as Error).message.slice(0, 500) } }),
        );
      }
    }
    // Throwing hands the job back to BullMQ for a retry with backoff — SENT rows are skipped then.
    if (failed && (job?.attemptsMade ?? 0) + 1 < (job?.opts.attempts ?? 1)) throw new Error(`${failed} delivery attempt(s) failed`);
    return { messages: outbound.length, failed };
  }

  /** Everything that touches the database happens here, in one tenant transaction. */
  private async plan(tx: AppTx, { tenantId, sessionId }: AbsenceJob): Promise<Outbound[] | null> {
    const policy = await tx.tenantSettings.findUnique({ where: { tenantId }, select: { notifyGuardianOnAbsence: true } });
    if (!policy?.notifyGuardianOnAbsence) return null;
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

    const outbound: Outbound[] = [];
    for (const r of session.records) {
      const child = bn && r.student.fullNameBn ? r.student.fullNameBn : r.student.fullName;
      const where = `${bn && cls.nameBn ? cls.nameBn : cls.name} · ${bn && session.section.nameBn ? session.section.nameBn : session.section.name}`;
      const title = bn ? `অনুপস্থিত: ${child}` : `Absent today: ${child}`;
      const text = bn
        ? `${school}: আপনার সন্তান ${child} ${date} তারিখে (${where}) অনুপস্থিত ছিল। অপ্রত্যাশিত হলে বিদ্যালয়ে যোগাযোগ করুন।`
        : `${school}: ${child} was marked absent on ${date} (${where}). Please contact the school if this is unexpected.`;
      const eventKey = `absence:${session.id}:${r.studentId}`;
      for (const { guardian: g } of r.student.guardians) {
        const key = `${eventKey}:${g.id}`;
        if (g.userId) {
          const n = await tx.notification.createMany({
            data: [{ tenantId, userId: g.userId, kind: KIND, title, body: text, link: `/portal/attendance?child=${r.studentId}`, dedupeKey: eventKey }],
            skipDuplicates: true,
          });
          await this.attempt(tx, tenantId, key, "IN_APP", "in-app", g.userId, null, n.count ? "SENT" : "SKIPPED");
        }
        const targets: ["SMS" | "EMAIL", string | null][] = [["SMS", g.phone], ["EMAIL", g.email]];
        for (const [channel, to] of targets) {
          if (!to) continue;
          const id = await this.attempt(tx, tenantId, key, channel, channel === "SMS" ? (this.messaging.sms?.name ?? "disabled") : (this.messaging.email?.name ?? "disabled"), g.userId, maskDestination(to), "PENDING");
          if (id) outbound.push({ attemptId: id, channel, to, subject: title, text });
        }
      }
    }
    return outbound;
  }

  /**
   * Claims (tenant, key, channel) for THIS run. Returns the attempt id when this run must send:
   * the row is new, or a previous try FAILED (or stalled in PENDING for > 2 min). The claim is a
   * conditional UPDATE, so two concurrent runs (a BullMQ retry and a manual re-run) can never
   * both send the same message. SENT / SKIPPED rows are never touched again.
   */
  private async attempt(tx: AppTx, tenantId: string, dedupeKey: string, channel: DeliveryChannel, provider: string, userId: string | null, masked: string | null, status: "PENDING" | "SENT" | "SKIPPED") {
    const created = await tx.deliveryAttempt.createMany({
      data: [{ tenantId, dedupeKey, channel, kind: KIND, provider, recipientUserId: userId, recipientMasked: masked, status, attempts: status === "PENDING" ? 0 : 1 }],
      skipDuplicates: true,
    });
    const where = { tenantId_dedupeKey_channel: { tenantId, dedupeKey, channel } };
    if (status !== "PENDING") return null;
    if (!created.count) {
      const claimed = await tx.deliveryAttempt.updateMany({
        where: { tenantId, dedupeKey, channel, OR: [{ status: "FAILED" }, { status: "PENDING", updatedAt: { lt: new Date(Date.now() - 120_000) } }] },
        data: { status: "PENDING" },
      });
      if (!claimed.count) return null;
    }
    return (await tx.deliveryAttempt.findUniqueOrThrow({ where, select: { id: true } })).id;
  }
}
