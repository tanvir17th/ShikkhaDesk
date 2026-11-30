import { Injectable } from "@nestjs/common";
import { minorToDecimalString, toCsv, type ReportKey, type ReportQuery, type SubjectOutcome } from "@shikkhadesk/shared";
import { AuditService } from "../audit/audit.service.js";
import { can } from "../authz/access-policy.js";
import type { Principal } from "../authz/principal.js";
import { assertCan } from "../authz/scope.js";
import { AppException } from "../common/app-exception.js";
import { fromDate, toDate, todayIso } from "../common/dates.js";
import type { AppTx } from "../database/prisma.factory.js";
import { TenantDb } from "../database/tenant-db.service.js";
import { DocumentsService } from "../pdf/documents.service.js";
import type { Prisma } from "../generated/prisma/client.js";
import { assertStudentFinance, invoiceScopeWhere, paymentScopeWhere } from "../finance/finance-access.js";

export type ColumnType = "text" | "money" | "date" | "number" | "percent" | "decimal";
export interface ReportColumn {
  key: string;
  label: string;
  /** Bangla label for the UI and PDF. */
  labelBn: string;
  type: ColumnType;
}
export type Cell = string | number | bigint | null;
export interface ReportResult {
  key: ReportKey;
  title: string;
  titleBn: string;
  columns: ReportColumn[];
  rows: Record<string, Cell>[];
  totals: Record<string, Cell> | null;
  meta: Record<string, unknown>;
}

const col = (key: string, label: string, labelBn: string, type: ColumnType = "text"): ReportColumn => ({ key, label, labelBn, type });
const DAY = 86_400_000;
/** Streaming PDFs stop here; larger reports go through the background export queue. */
export const SYNC_PDF_MAX_ROWS = 2_000;

/** Which domain permission each report also needs (besides report.read / report.export). */
const DOMAIN: Record<ReportKey, "finance.read" | "exam.read"> = {
  "student-ledger": "finance.read",
  "outstanding-dues": "finance.read",
  "daily-collection": "finance.read",
  "exam-tabulation": "exam.read",
};

/** FR-079 – FR-083: filterable reports with audited exports. */
@Injectable()
export class ReportsService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
    private readonly documents: DocumentsService,
  ) {}

  assertAllowed(p: Principal, key: ReportKey, mode: "report.read" | "report.export") {
    if (!can(p, mode) || !can(p, DOMAIN[key])) throw new AppException("FORBIDDEN", "You don’t have access to this report.");
  }

  async run(p: Principal, key: ReportKey, q: ReportQuery): Promise<ReportResult> {
    this.assertAllowed(p, key, "report.read");
    return this.db.run((tx) => this.build(tx, p, key, q), undefined, { timeoutMs: 30_000 });
  }

  private build(tx: AppTx, p: Principal, key: ReportKey, q: ReportQuery) {
    switch (key) {
      case "student-ledger": return this.studentLedger(tx, p, q);
      case "outstanding-dues": return this.outstandingDues(tx, p, q);
      case "daily-collection": return this.dailyCollection(tx, p, q);
      case "exam-tabulation": return this.examTabulation(tx, p, q);
    }
  }

  /** Build for an export (permission re-checked; generous timeout for big tenants). */
  async buildForExport(p: Principal, key: ReportKey, q: ReportQuery, timeoutMs = 30_000) {
    this.assertAllowed(p, key, "report.export");
    return this.db.run(async (tx) => ({ result: await this.build(tx, p, key, q), tenant: await tx.tenant.findUniqueOrThrow({ where: { id: p.tenant!.tenantId }, select: { name: true } }) }), p, { timeoutMs });
  }

  /** CSV with Excel BOM + formula-injection protection; money as decimal taka. */
  static toCsv(r: ReportResult) {
    const cell = (c: ReportColumn, v: Cell) => (v == null ? "" : c.type === "money" ? minorToDecimalString(BigInt(v)) : String(v));
    const rows = r.rows.map((row) => r.columns.map((c) => cell(c, row[c.key] ?? null)));
    if (r.totals) rows.push(r.columns.map((c, i) => (i === 0 ? "TOTAL" : cell(c, r.totals![c.key] ?? null))));
    return toCsv(r.columns.map((c) => c.label), rows);
  }

  static subtitle(r: ReportResult, lang: "en" | "bn") {
    const m = r.meta as { student?: { fullName: string; fullNameBn: string | null; studentNo: string }; exam?: string; examBn?: string | null; class?: string; classBn?: string | null; from?: string; to?: string };
    return [
      m.student && `${lang === "bn" && m.student.fullNameBn ? m.student.fullNameBn : m.student.fullName} (${m.student.studentNo})`,
      m.exam && `${lang === "bn" && m.examBn ? m.examBn : m.exam} · ${lang === "bn" && m.classBn ? m.classBn : m.class}`,
      (m.from || m.to) && `${m.from ?? "…"} → ${m.to ?? "…"}`,
    ].filter(Boolean).join(" · ");
  }

  renderPdf(r: ReportResult, lang: "en" | "bn", tenantName: string) {
    return this.documents.report({ title: r.title, titleBn: r.titleBn, columns: r.columns, rows: r.rows, totals: r.totals, subtitle: ReportsService.subtitle(r, lang) }, lang, { name: tenantName, nameBn: null });
  }

  /** CSV export — every export is audited with its filters and row count (FR-082). */
  async exportCsv(p: Principal, key: ReportKey, q: ReportQuery) {
    this.assertAllowed(p, key, "report.export");
    return this.db.run(
      async (tx) => {
        const r = await this.build(tx, p, key, q);
        await this.audit.inTenant(tx, {
          tenantId: p.tenant!.tenantId, action: "report.exported", targetType: "report", targetId: undefined,
          metadata: { report: key, format: "csv", filters: q as Prisma.InputJsonValue, rows: r.rows.length },
        });
        return { filename: `${key}-${todayIso()}.csv`, csv: ReportsService.toCsv(r) };
      },
      undefined,
      { timeoutMs: 30_000 },
    );
  }

  /** Server-rendered PDF for reports small enough to stream (bigger ones: background export). */
  async exportPdf(p: Principal, key: ReportKey, q: ReportQuery, lang: "en" | "bn") {
    const { result, tenant } = await this.db.run(
      async (tx) => {
        this.assertAllowed(p, key, "report.export");
        const result = await this.build(tx, p, key, q);
        if (result.rows.length > SYNC_PDF_MAX_ROWS) {
          throw new AppException("VALIDATION_FAILED", `This report has ${result.rows.length} rows — use a background export for more than ${SYNC_PDF_MAX_ROWS}.`);
        }
        await this.audit.inTenant(tx, {
          tenantId: p.tenant!.tenantId, action: "report.exported", targetType: "report",
          metadata: { report: key, format: "pdf", filters: q as Prisma.InputJsonValue, rows: result.rows.length },
        });
        return { result, tenant: await tx.tenant.findUniqueOrThrow({ where: { id: p.tenant!.tenantId }, select: { name: true } }) };
      },
      undefined,
      { timeoutMs: 30_000 },
    );
    return { filename: `${key}-${todayIso()}.pdf`, pdf: await this.renderPdf(result, lang, tenant.name) };
  }

  /** PDFs are produced by the browser's print pipeline; the export itself is recorded here first. */
  async auditPrint(p: Principal, input: { report: ReportKey; format: "csv" | "pdf"; filters: ReportQuery; rows: number }) {
    this.assertAllowed(p, input.report, "report.export");
    await this.db.run((tx) =>
      this.audit.inTenant(tx, {
        tenantId: p.tenant!.tenantId, action: "report.exported", targetType: "report",
        metadata: { report: input.report, format: input.format, filters: input.filters as Prisma.InputJsonValue, rows: input.rows },
      }),
    );
    return { ok: true };
  }

  // ── Student ledger ───────────────────────────────────────────────────────────
  private async studentLedger(tx: AppTx, p: Principal, q: ReportQuery): Promise<ReportResult> {
    if (!q.studentId) throw new AppException("VALIDATION_FAILED", "Choose a student.");
    const st = await tx.student.findUnique({ where: { id: q.studentId }, select: { id: true, institutionId: true, studentNo: true, fullName: true, fullNameBn: true } });
    if (!st) throw new AppException("NOT_FOUND", "Student not found.");
    await assertStudentFinance(tx, p, "finance.read", st);
    const range = (d: Date) => (!q.from || fromDate(d)! >= q.from) && (!q.to || fromDate(d)! <= q.to);

    const invoices = await tx.invoice.findMany({ where: { studentId: st.id }, select: { id: true, number: true, issueDate: true, subtotalMinor: true, discountMinor: true, status: true, voidedAt: true, note: true } });
    const concessions = await tx.concession.findMany({
      where: { status: "APPROVED", invoiceItem: { invoice: { studentId: st.id } } },
      select: { type: true, amountMinor: true, decidedAt: true, reason: true, invoiceItem: { select: { description: true, invoice: { select: { number: true } } } } },
    });
    const payments = await tx.payment.findMany({
      where: { studentId: st.id, status: { in: ["CONFIRMED", "REVERSED"] } },
      select: { number: true, method: true, amountMinor: true, receivedOn: true, receipt: { select: { number: true } }, reversals: { select: { type: true, amountMinor: true, reversedOn: true, reason: true } } },
    });

    type E = { date: string; order: number; type: string; ref: string; description: string; debit: bigint; credit: bigint };
    const entries: E[] = [];
    for (const i of invoices) {
      entries.push({ date: fromDate(i.issueDate)!, order: 0, type: "INVOICE", ref: i.number, description: i.note ?? "Invoice", debit: i.subtotalMinor, credit: 0n });
      // A void invoice is cancelled by an equal credit on the void date (net of concessions already credited).
      if (i.status === "VOID" && i.voidedAt) entries.push({ date: fromDate(i.voidedAt)!, order: 3, type: "VOID", ref: i.number, description: "Invoice voided", debit: 0n, credit: i.subtotalMinor - i.discountMinor });
    }
    for (const c of concessions) {
      entries.push({ date: fromDate(c.decidedAt!)!, order: 1, type: c.type, ref: c.invoiceItem.invoice.number, description: `${c.invoiceItem.description} — ${c.reason}`, debit: 0n, credit: c.amountMinor });
    }
    for (const pay of payments) {
      entries.push({ date: fromDate(pay.receivedOn)!, order: 2, type: "PAYMENT", ref: pay.receipt ? `${pay.number} / ${pay.receipt.number}` : pay.number, description: pay.method.replace("_", " "), debit: 0n, credit: pay.amountMinor });
      for (const r of pay.reversals) entries.push({ date: fromDate(r.reversedOn)!, order: 4, type: r.type, ref: pay.number, description: r.reason, debit: r.amountMinor, credit: 0n });
    }
    entries.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order || a.ref.localeCompare(b.ref));

    // Opening balance = everything before `from`.
    let balance = 0n;
    let debit = 0n;
    let credit = 0n;
    const rows: Record<string, Cell>[] = [];
    for (const e of entries) {
      if (q.from && e.date < q.from) {
        balance += e.debit - e.credit;
        continue;
      }
      if (!range(toDate(e.date))) continue;
      if (rows.length === 0 && balance !== 0n) rows.push({ date: q.from ?? e.date, type: "OPENING", ref: "", description: "Opening balance", debit: null, credit: null, balance });
      balance += e.debit - e.credit;
      debit += e.debit;
      credit += e.credit;
      rows.push({ date: e.date, type: e.type, ref: e.ref, description: e.description, debit: e.debit || null, credit: e.credit || null, balance });
    }
    return {
      key: "student-ledger", title: "Student ledger", titleBn: "শিক্ষার্থীর খতিয়ান",
      columns: [
        col("date", "Date", "তারিখ", "date"), col("type", "Entry", "এন্ট্রি"), col("ref", "Reference", "রেফারেন্স"), col("description", "Description", "বিবরণ"),
        col("debit", "Charged", "ধার্য", "money"), col("credit", "Paid / credited", "পরিশোধ / জমা", "money"), col("balance", "Balance", "স্থিতি", "money"),
      ],
      rows,
      totals: { debit, credit, balance },
      meta: { student: { id: st.id, studentNo: st.studentNo, fullName: st.fullName, fullNameBn: st.fullNameBn } },
    };
  }

  // ── Outstanding dues register ────────────────────────────────────────────────
  private async outstandingDues(tx: AppTx, p: Principal, q: ReportQuery): Promise<ReportResult> {
    const enrollmentFilter = q.classId || q.sectionId ? { enrollments: { some: { status: "ACTIVE" as const, ...(q.classId ? { classId: q.classId } : {}), ...(q.sectionId ? { sectionId: q.sectionId } : {}) } } } : {};
    const invoices = await tx.invoice.findMany({
      where: {
        AND: [
          invoiceScopeWhere(p, "finance.read"),
          { status: { in: ["ISSUED", "PARTIALLY_PAID"] } },
          q.academicYearId ? { academicYearId: q.academicYearId } : {},
          Object.keys(enrollmentFilter).length ? { student: enrollmentFilter } : {},
          q.to ? { dueDate: { lte: toDate(q.to) } } : {},
        ],
      },
      select: {
        subtotalMinor: true, discountMinor: true, paidMinor: true, dueDate: true,
        student: {
          select: {
            id: true, studentNo: true, fullName: true, fullNameBn: true,
            enrollments: { where: { status: "ACTIVE" }, select: { rollNo: true, class: { select: { name: true, sortOrder: true } }, section: { select: { name: true } } } },
            guardians: { where: { isPrimary: true }, select: { guardian: { select: { phone: true } } } },
          },
        },
      },
    });
    const today = toDate(todayIso());
    const by = new Map<string, { s: (typeof invoices)[number]["student"]; count: number; net: bigint; paid: bigint; oldest: Date }>();
    for (const i of invoices) {
      const cur = by.get(i.student.id) ?? { s: i.student, count: 0, net: 0n, paid: 0n, oldest: i.dueDate };
      cur.count++;
      cur.net += i.subtotalMinor - i.discountMinor;
      cur.paid += i.paidMinor;
      if (i.dueDate < cur.oldest) cur.oldest = i.dueDate;
      by.set(i.student.id, cur);
    }
    const min = q.minDueMinor ?? 1n;
    const rows = [...by.values()]
      .map((v) => ({ ...v, due: v.net - v.paid }))
      .filter((v) => v.due >= min)
      .sort((a, b) => (a.due === b.due ? a.s.studentNo.localeCompare(b.s.studentNo) : a.due > b.due ? -1 : 1))
      .map((v) => {
        const e = v.s.enrollments[0];
        return {
          studentId: v.s.id, studentNo: v.s.studentNo, name: v.s.fullName, class: e?.class.name ?? null, section: e?.section.name ?? null, roll: e?.rollNo ?? null,
          guardianPhone: v.s.guardians[0]?.guardian.phone ?? null, invoices: v.count, billed: v.net, paid: v.paid, due: v.due,
          oldestDue: fromDate(v.oldest), daysOverdue: Math.max(0, Math.floor((today.getTime() - v.oldest.getTime()) / DAY)),
        };
      });
    const sum = (k: "billed" | "paid" | "due") => rows.reduce((s, r) => s + (r[k] as bigint), 0n);
    return {
      key: "outstanding-dues", title: "Outstanding dues register", titleBn: "বকেয়া রেজিস্টার",
      columns: [
        col("studentNo", "Student ID", "শিক্ষার্থী আইডি"), col("name", "Name", "নাম"), col("class", "Class", "শ্রেণি"), col("section", "Section", "শাখা"),
        col("roll", "Roll", "রোল", "number"), col("guardianPhone", "Guardian phone", "অভিভাবকের ফোন"), col("invoices", "Invoices", "ইনভয়েস", "number"),
        col("billed", "Billed (net)", "ধার্য (নিট)", "money"), col("paid", "Paid", "পরিশোধিত", "money"), col("due", "Due", "বকেয়া", "money"),
        col("oldestDue", "Oldest due date", "প্রথম বকেয়ার তারিখ", "date"), col("daysOverdue", "Days overdue", "বিলম্ব (দিন)", "number"),
      ],
      rows,
      totals: { billed: sum("billed"), paid: sum("paid"), due: sum("due"), invoices: rows.reduce((s, r) => s + r.invoices, 0) },
      meta: { students: rows.length },
    };
  }

  // ── Daily collection summary ─────────────────────────────────────────────────
  private async dailyCollection(tx: AppTx, p: Principal, q: ReportQuery): Promise<ReportResult> {
    const to = q.to ?? todayIso();
    const from = q.from ?? to;
    if (from > to) throw new AppException("VALIDATION_FAILED", "‘From’ is after ‘to’.");
    if ((toDate(to).getTime() - toDate(from).getTime()) / DAY > 366) throw new AppException("VALIDATION_FAILED", "Choose a range of one year or less.");
    const scope = paymentScopeWhere(p, "finance.read");
    const payments = await tx.payment.findMany({
      where: { AND: [scope, { status: { in: ["CONFIRMED", "REVERSED"] } }, { receivedOn: { gte: toDate(from), lte: toDate(to) } }] },
      select: { receivedOn: true, method: true, amountMinor: true },
    });
    const reversals = await tx.paymentReversal.findMany({
      where: { reversedOn: { gte: toDate(from), lte: toDate(to) }, payment: scope },
      select: { reversedOn: true, amountMinor: true, payment: { select: { method: true } } },
    });
    const key = (d: Date, m: string) => `${fromDate(d)}|${m}`;
    const agg = new Map<string, { count: number; gross: bigint; revCount: number; rev: bigint }>();
    const get = (k: string) => agg.get(k) ?? agg.set(k, { count: 0, gross: 0n, revCount: 0, rev: 0n }).get(k)!;
    for (const x of payments) {
      const a = get(key(x.receivedOn, x.method));
      a.count++;
      a.gross += x.amountMinor;
    }
    for (const r of reversals) {
      const a = get(key(r.reversedOn, r.payment.method));
      a.revCount++;
      a.rev += r.amountMinor;
    }
    const rows = [...agg.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => {
        const [date, method] = k.split("|");
        return { date: date!, method: method!, payments: v.count, gross: v.gross, reversals: v.revCount, reversed: v.rev, net: v.gross - v.rev };
      });
    const total = <K extends "gross" | "reversed" | "net">(k: K) => rows.reduce((s, r) => s + r[k], 0n);
    return {
      key: "daily-collection", title: "Daily collection summary", titleBn: "দৈনিক আদায় সারাংশ",
      columns: [
        col("date", "Date", "তারিখ", "date"), col("method", "Method", "মাধ্যম"), col("payments", "Payments", "পেমেন্ট", "number"),
        col("gross", "Collected", "আদায়", "money"), col("reversals", "Reversals", "রিভার্সাল", "number"), col("reversed", "Reversed", "ফেরত/বাতিল", "money"),
        col("net", "Net", "নিট", "money"),
      ],
      rows,
      totals: { payments: rows.reduce((s, r) => s + r.payments, 0), gross: total("gross"), reversals: rows.reduce((s, r) => s + r.reversals, 0), reversed: total("reversed"), net: total("net") },
      meta: { from, to },
    };
  }

  // ── Exam tabulation sheet ────────────────────────────────────────────────────
  private async examTabulation(tx: AppTx, p: Principal, q: ReportQuery): Promise<ReportResult> {
    if (!q.examClassId) throw new AppException("VALIDATION_FAILED", "Choose an exam and class.");
    const ec = await tx.examClass.findUnique({
      where: { id: q.examClassId },
      include: {
        exam: { select: { name: true, nameBn: true, institutionId: true } },
        class: { select: { name: true, nameBn: true } },
        subjects: { orderBy: { subject: { code: "asc" } }, select: { id: true, subject: { select: { code: true, name: true, nameBn: true } } } },
      },
    });
    if (!ec) throw new AppException("NOT_FOUND", "Exam class not found.");
    assertCan(p, "exam.read", { institutionId: ec.exam.institutionId });
    const results = await tx.result.findMany({
      where: { examClassId: ec.id, ...(q.sectionId ? { enrollment: { sectionId: q.sectionId } } : {}) },
      include: { student: { select: { studentNo: true, fullName: true } }, enrollment: { select: { rollNo: true, section: { select: { name: true } } } } },
      orderBy: [{ rank: { sort: "asc", nulls: "last" } }, { enrollment: { rollNo: { sort: "asc", nulls: "last" } } }],
    });
    const subjectCols = ec.subjects.flatMap((s) => [
      col(`m_${s.id}`, `${s.subject.code} marks`, `${s.subject.nameBn ?? s.subject.code} নম্বর`, "decimal"),
      col(`g_${s.id}`, `${s.subject.code} grade`, `${s.subject.nameBn ?? s.subject.code} গ্রেড`),
    ]);
    const rows = results.map((r) => {
      const subs = new Map((r.subjects as unknown as SubjectOutcome[]).map((s) => [s.examSubjectId, s]));
      const row: Record<string, Cell> = {
        roll: r.enrollment.rollNo, studentNo: r.student.studentNo, name: r.student.fullName, section: r.enrollment.section.name,
      };
      for (const s of ec.subjects) {
        const o = subs.get(s.id);
        row[`m_${s.id}`] = o ? (o.absent ? "AB" : o.obtained) : null;
        row[`g_${s.id}`] = o ? o.letter : null;
      }
      Object.assign(row, { total: r.totalObtained.toNumber(), percentage: r.percentage.toNumber(), gpa: r.gpa.toFixed(2), letter: r.letter, result: r.isPass ? "PASS" : "FAIL", rank: r.rank });
      return row;
    });
    const passed = results.filter((r) => r.isPass).length;
    return {
      key: "exam-tabulation", title: "Exam tabulation sheet", titleBn: "পরীক্ষার টেবুলেশন শিট",
      columns: [
        col("roll", "Roll", "রোল", "number"), col("studentNo", "Student ID", "শিক্ষার্থী আইডি"), col("name", "Name", "নাম"), col("section", "Section", "শাখা"),
        ...subjectCols,
        col("total", "Total", "মোট", "decimal"), col("percentage", "%", "%", "percent"), col("gpa", "GPA", "জিপিএ"), col("letter", "Grade", "গ্রেড"),
        col("result", "Result", "ফলাফল"), col("rank", "Position", "মেধাক্রম", "number"),
      ],
      rows,
      totals: null,
      meta: {
        exam: ec.exam.name, examBn: ec.exam.nameBn, class: ec.class.name, classBn: ec.class.nameBn, resultStatus: ec.resultStatus,
        students: results.length, passed, passRate: results.length ? Math.round((passed / results.length) * 10_000) / 100 : null,
      },
    };
  }
}
