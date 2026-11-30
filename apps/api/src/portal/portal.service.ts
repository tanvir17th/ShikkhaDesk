import { Inject, Injectable } from "@nestjs/common";
import { ENV, type Env } from "../config/env.js";
import { attendancePercent } from "@shikkhadesk/shared";
import { can } from "../authz/access-policy.js";
import type { Principal } from "../authz/principal.js";
import { AppException } from "../common/app-exception.js";
import { fromDate, toDate, todayIso } from "../common/dates.js";
import { serialize } from "../common/serialize.js";
import type { AppTx } from "../database/prisma.factory.js";
import { TenantDb } from "../database/tenant-db.service.js";
import { AuditService } from "../audit/audit.service.js";
import { buildTranscript } from "../exams/exams.service.js";
import { PaymentsService } from "../finance/payments.service.js";
import { DocumentsService } from "../pdf/documents.service.js";
import type { PdfLang } from "../pdf/templates.js";

/**
 * FR-075 – FR-078. Every read is pinned to the students LINKED to the caller:
 *   STUDENT  → the student record whose user_id is the caller,
 *   GUARDIAN → students linked through student_guardians to the caller's guardian record.
 * Anything else is "not found" — guardians can never reach someone else's child (SRS 14.2).
 */
@Injectable()
export class PortalService {
  constructor(
    private readonly db: TenantDb,
    private readonly payments: PaymentsService,
    private readonly documents: DocumentsService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private async linkedIds(tx: AppTx, p: Principal) {
    const ids = new Set<string>();
    if (can(p, "portal.self")) for (const s of await tx.student.findMany({ where: { userId: p.userId }, select: { id: true } })) ids.add(s.id);
    if (can(p, "portal.guardian")) {
      for (const s of await tx.student.findMany({ where: { guardians: { some: { guardian: { userId: p.userId } } } }, select: { id: true } })) ids.add(s.id);
    }
    return ids;
  }

  private async assertLinked(tx: AppTx, p: Principal, studentId: string) {
    if (!(await this.linkedIds(tx, p)).has(studentId)) throw new AppException("NOT_FOUND", "Student not found.");
  }

  private assertPortal(p: Principal) {
    if (!can(p, "portal.self") && !can(p, "portal.guardian")) throw new AppException("FORBIDDEN", "The portal is for students and guardians.");
  }

  private enrollment(tx: AppTx, studentId: string) {
    return tx.enrollment.findFirst({
      where: { studentId, status: "ACTIVE" },
      select: {
        id: true, rollNo: true, sectionId: true, academicYearId: true,
        academicYear: { select: { name: true, institutionId: true } },
        class: { select: { id: true, name: true, nameBn: true } },
        section: { select: { id: true, name: true, campus: { select: { name: true } } } },
      },
    });
  }

  async me(p: Principal) {
    this.assertPortal(p);
    return this.db.run(async (tx) => {
      const ids = [...(await this.linkedIds(tx, p))];
      const students = await tx.student.findMany({
        where: { id: { in: ids } },
        orderBy: { fullName: "asc" },
        select: {
          id: true, studentNo: true, fullName: true, fullNameBn: true, photoFileId: true, status: true, userId: true,
          institution: { select: { name: true, nameBn: true } },
          enrollments: { where: { status: "ACTIVE" }, select: { rollNo: true, class: { select: { name: true, nameBn: true } }, section: { select: { name: true } } } },
        },
      });
      return serialize({
        role: can(p, "portal.guardian") ? "guardian" : "student",
        children: students.map(({ enrollments, userId, ...s }) => ({ ...s, self: userId === p.userId, enrollment: enrollments[0] ?? null })),
      });
    });
  }

  async overview(p: Principal, studentId: string) {
    this.assertPortal(p);
    return this.db.run(async (tx) => {
      await this.assertLinked(tx, p, studentId);
      const today = todayIso();
      const monthStart = `${today.slice(0, 8)}01`;
      const e = await this.enrollment(tx, studentId);
      const records = await tx.attendanceRecord.findMany({
        where: { studentId, session: { subjectId: null, status: "SUBMITTED", date: { gte: toDate(monthStart), lte: toDate(today) } } },
        select: { status: true, session: { select: { date: true } } },
      });
      const c = { present: 0, late: 0, absent: 0, excused: 0 };
      for (const r of records) c[r.status.toLowerCase() as keyof typeof c]++;
      const todayStatus = records.find((r) => fromDate(r.session.date) === today)?.status ?? null;
      const due = await tx.invoice.aggregate({ where: { studentId, status: { in: ["ISSUED", "PARTIALLY_PAID"] } }, _sum: { subtotalMinor: true, discountMinor: true, paidMinor: true }, _min: { dueDate: true } });
      const latest = await tx.result.findFirst({
        where: { studentId, examClass: { resultStatus: "PUBLISHED" } },
        orderBy: { examClass: { publishedAt: "desc" } },
        select: { gpa: true, letter: true, isPass: true, rank: true, examClass: { select: { exam: { select: { name: true, nameBn: true } } } } },
      });
      // What's on today (Sun=0 … Sat=6 in the institution's week).
      const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
      const classesToday = e
        ? await tx.timetableEntry.findMany({
            where: { sectionId: e.sectionId, academicYearId: e.academicYearId, dayOfWeek: dow },
            orderBy: { period: "asc" },
            select: { period: true, subject: { select: { name: true, nameBn: true } }, room: { select: { code: true } }, teacher: { select: { employee: { select: { fullName: true } } } } },
          })
        : [];
      const periods = e ? await tx.period.findMany({ where: { institutionId: e.academicYear.institutionId }, select: { number: true, startTime: true, endTime: true } }) : [];
      const time = new Map(periods.map((x) => [x.number, x]));
      return serialize({
        enrollment: e,
        attendance: { month: monthStart.slice(0, 7), ...c, rate: attendancePercent(c), today: todayStatus },
        dues: { dueMinor: (due._sum.subtotalMinor ?? 0n) - (due._sum.discountMinor ?? 0n) - (due._sum.paidMinor ?? 0n), nextDueDate: due._min.dueDate },
        latestResult: latest ? { exam: latest.examClass.exam, gpa: latest.gpa, letter: latest.letter, isPass: latest.isPass, rank: latest.rank } : null,
        today: classesToday.map((x) => ({ ...x, startTime: time.get(x.period)?.startTime ?? null, endTime: time.get(x.period)?.endTime ?? null })),
      });
    });
  }

  async timetable(p: Principal, studentId: string) {
    this.assertPortal(p);
    return this.db.run(async (tx) => {
      await this.assertLinked(tx, p, studentId);
      const e = await this.enrollment(tx, studentId);
      if (!e) return serialize({ enrollment: null, periods: [], entries: [] });
      const [periods, entries] = [
        await tx.period.findMany({ where: { institutionId: e.academicYear.institutionId }, orderBy: { number: "asc" } }),
        await tx.timetableEntry.findMany({
          where: { sectionId: e.sectionId, academicYearId: e.academicYearId },
          select: { id: true, dayOfWeek: true, period: true, subject: { select: { code: true, name: true, nameBn: true } }, room: { select: { code: true } }, teacher: { select: { employee: { select: { fullName: true, fullNameBn: true } } } } },
        }),
      ];
      return serialize({ enrollment: e, periods, entries });
    });
  }

  async attendance(p: Principal, studentId: string, month?: string) {
    this.assertPortal(p);
    return this.db.run(async (tx) => {
      await this.assertLinked(tx, p, studentId);
      const m = month ?? todayIso().slice(0, 7);
      const start = toDate(`${m}-01`);
      const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
      const records = await tx.attendanceRecord.findMany({
        where: { studentId, session: { subjectId: null, status: "SUBMITTED", date: { gte: start, lte: end } } },
        select: { status: true, remark: true, session: { select: { date: true } } },
        orderBy: { session: { date: "asc" } },
      });
      const c = { present: 0, late: 0, absent: 0, excused: 0 };
      for (const r of records) c[r.status.toLowerCase() as keyof typeof c]++;
      return serialize({ month: m, days: records.map((r) => ({ date: fromDate(r.session.date), status: r.status, remark: r.remark })), summary: { ...c, rate: attendancePercent(c) } });
    });
  }

  /**
   * FR-077: published results only (BR-006). DRAFT / REVIEWED / APPROVED results are filtered
   * in the query itself — they never leave the database for a portal user.
   */
  async results(p: Principal, studentId: string) {
    this.assertPortal(p);
    return this.db.run(async (tx) => {
      await this.assertLinked(tx, p, studentId);
      const d = await buildTranscript(tx, studentId, { publishedOnly: true });
      return {
        results: d.transcripts.map(({ computedAt: _c, ...r }) => r),
        subjectNames: d.subjectNames,
        componentNames: d.componentNames,
      };
    });
  }

  /** Official transcript PDF for ONE published result of a linked student. */
  async transcriptPdf(p: Principal, studentId: string, resultId: string, lang: PdfLang) {
    this.assertPortal(p);
    const { data, logo } = await this.db.run(async (tx) => {
      await this.assertLinked(tx, p, studentId);
      const data = await buildTranscript(tx, studentId, { resultId, publishedOnly: true });
      if (data.transcripts.length !== 1) throw new AppException("NOT_FOUND", "Result not found.");
      await this.audit.inTenant(tx, {
        tenantId: p.tenant!.tenantId, action: "document.generated", targetType: "result", targetId: resultId,
        metadata: { document: "transcript", format: "pdf", channel: "portal", studentId },
      });
      return { data, logo: await this.documents.logo(tx, data.institution.logoFileId) };
    });
    return { pdf: await this.documents.transcript(data, lang, logo), fileName: `transcript-${data.student.studentNo}-${data.transcripts[0]!.exam.code}.pdf` };
  }

  async fees(p: Principal, studentId: string) {
    this.assertPortal(p);
    return this.db.run(async (tx) => {
      await this.assertLinked(tx, p, studentId);
      const invoices = await tx.invoice.findMany({
        where: { studentId, status: { not: "VOID" } },
        orderBy: [{ dueDate: "desc" }],
        select: {
          id: true, number: true, status: true, issueDate: true, dueDate: true, subtotalMinor: true, discountMinor: true, paidMinor: true, note: true,
          items: { orderBy: { sortOrder: "asc" }, select: { description: true, amountMinor: true, discountMinor: true, paidMinor: true } },
        },
      });
      const payments = await tx.payment.findMany({
        where: { studentId, status: { in: ["CONFIRMED", "REVERSED"] } },
        orderBy: { receivedOn: "desc" },
        select: { id: true, number: true, method: true, status: true, amountMinor: true, receivedOn: true, receipt: { select: { number: true } } },
      });
      const open = invoices.filter((i) => i.status === "ISSUED" || i.status === "PARTIALLY_PAID");
      return serialize({
        dueMinor: open.reduce((s, i) => s + i.subtotalMinor - i.discountMinor - i.paidMinor, 0n),
        invoices: invoices.map((i) => ({ ...i, dueMinor: i.subtotalMinor - i.discountMinor - i.paidMinor })),
        payments,
      });
    });
  }

  /**
   * FR-069 "Pay now" for a linked student's invoice. Creates a PENDING payment + gateway
   * checkout; the return page polls `paymentStatus` — confirmation only ever comes from the
   * signed, server-verified webhook (BR-009), idempotent per key (BR-010).
   */
  async payNow(p: Principal, input: { idempotencyKey: string; invoiceId: string; amountMinor?: bigint; provider: string }) {
    this.assertPortal(p);
    return this.payments.startOnline(
      p,
      input,
      async (tx, inv) => this.assertLinked(tx, p, inv.studentId),
      (id) => `${this.env.PUBLIC_APP_URL}/payment/success?payment=${id}`,
    );
  }

  /** What the return page shows: the LEDGER's status, never what the redirect claimed. */
  async paymentStatus(p: Principal, paymentId: string) {
    this.assertPortal(p);
    return this.db.run(async (tx) => {
      const pay = await tx.payment.findUnique({
        where: { id: paymentId },
        select: { id: true, number: true, status: true, amountMinor: true, studentId: true, provider: true, confirmedAt: true, receipt: { select: { number: true } }, targetInvoice: { select: { number: true } } },
      });
      if (!pay) throw new AppException("NOT_FOUND", "Payment not found.");
      await this.assertLinked(tx, p, pay.studentId);
      return serialize({ ...pay, receiptNumber: pay.receipt?.number ?? null, invoiceNumber: pay.targetInvoice?.number ?? null, receipt: undefined, targetInvoice: undefined });
    });
  }

  async receiptPdf(p: Principal, paymentId: string, lang: PdfLang) {
    this.assertPortal(p);
    const doc = await this.db.run(async (tx) => {
      const pay = await tx.payment.findUnique({ where: { id: paymentId }, select: { studentId: true, status: true } });
      if (!pay || !["CONFIRMED", "REVERSED"].includes(pay.status)) throw new AppException("NOT_FOUND", "Receipt not found.");
      await this.assertLinked(tx, p, pay.studentId);
      return this.payments.receiptDocument(tx, paymentId, "portal");
    });
    return this.payments.renderReceipt(doc, lang);
  }

  async receipt(p: Principal, paymentId: string) {
    this.assertPortal(p);
    return this.db.run(async (tx) => {
      const pay = await tx.payment.findUnique({ where: { id: paymentId }, select: { studentId: true, status: true } });
      if (!pay || !["CONFIRMED", "REVERSED"].includes(pay.status)) throw new AppException("NOT_FOUND", "Receipt not found.");
      await this.assertLinked(tx, p, pay.studentId);
      return this.payments.detail(tx, paymentId);
    });
  }
}
