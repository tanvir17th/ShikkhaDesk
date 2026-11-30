import { Injectable } from "@nestjs/common";
import { attendancePercent } from "@shikkhadesk/shared";
import { myTeachingSections } from "../academic/teaching-scope.js";
import { can } from "../authz/access-policy.js";
import type { Principal } from "../authz/principal.js";
import { institutionCampusFilter } from "../authz/scope.js";
import { fromDate, toDate, todayIso } from "../common/dates.js";
import { serialize } from "../common/serialize.js";
import type { AppTx } from "../database/prisma.factory.js";
import { TenantDb } from "../database/tenant-db.service.js";
import type { Prisma } from "../generated/prisma/client.js";
import { invoiceScopeWhere, paymentScopeWhere } from "../finance/finance-access.js";
import { studentScopeWhere } from "../students/student-access.js";

const DAY = 86_400_000;
const addDays = (iso: string, n: number) => fromDate(new Date(toDate(iso).getTime() + n * DAY))!;

/**
 * FR-079 role-scoped KPIs. Each block appears only when the caller holds the permission,
 * and every number is computed inside that permission's institution/campus scope.
 */
@Injectable()
export class DashboardService {
  constructor(private readonly db: TenantDb) {}

  async get(p: Principal) {
    const today = todayIso();
    return this.db.run(
      async (tx) =>
        serialize({
          today,
          finance: can(p, "finance.read") ? await this.finance(tx, p, today) : null,
          attendance: can(p, "attendance.read") ? await this.attendance(tx, p, today) : null,
          enrollment: can(p, "student.read") ? await this.enrollment(tx, p, today) : null,
          teaching: p.tenant?.teaching?.length ? await this.teaching(tx, p, today) : null,
          approvals: can(p, "concession.approve")
            ? { pendingConcessions: await tx.concession.count({ where: { status: "PENDING", requestedById: { not: p.userId }, invoiceItem: { invoice: invoiceScopeWhere(p, "concession.approve") } } }) }
            : null,
        }),
      undefined,
      { timeoutMs: 20_000 },
    );
  }

  private async finance(tx: AppTx, p: Principal, today: string) {
    const inv = invoiceScopeWhere(p, "finance.read");
    const pay = paymentScopeWhere(p, "finance.read");
    const open: Prisma.InvoiceWhereInput = { AND: [inv, { status: { in: ["ISSUED", "PARTIALLY_PAID"] } }] };
    const billedAgg = await tx.invoice.aggregate({ where: { AND: [inv, { status: { not: "VOID" } }, { academicYear: { isCurrent: true } }] }, _sum: { subtotalMinor: true, discountMinor: true, paidMinor: true } });
    const openAgg = await tx.invoice.aggregate({ where: open, _sum: { subtotalMinor: true, discountMinor: true, paidMinor: true } });
    const overdueAgg = await tx.invoice.aggregate({ where: { AND: [open, { dueDate: { lt: toDate(today) } }] }, _sum: { subtotalMinor: true, discountMinor: true, paidMinor: true }, _count: true });
    const overdueStudents = (await tx.invoice.groupBy({ by: ["studentId"], where: { AND: [open, { dueDate: { lt: toDate(today) } }] } })).length;

    // Net collection per day for the last 14 days (confirmed in, reversals out).
    const from = addDays(today, -13);
    const days = await tx.payment.groupBy({
      by: ["receivedOn"], where: { AND: [pay, { status: { in: ["CONFIRMED", "REVERSED"] } }, { receivedOn: { gte: toDate(from), lte: toDate(today) } }] }, _sum: { amountMinor: true },
    });
    const revs = await tx.paymentReversal.groupBy({ by: ["reversedOn"], where: { reversedOn: { gte: toDate(from), lte: toDate(today) }, payment: pay }, _sum: { amountMinor: true } });
    const series = Array.from({ length: 14 }, (_, i) => {
      const d = addDays(from, i);
      const inn = days.find((x) => fromDate(x.receivedOn) === d)?._sum.amountMinor ?? 0n;
      const out = revs.find((x) => fromDate(x.reversedOn) === d)?._sum.amountMinor ?? 0n;
      return { date: d, netMinor: inn - out };
    });
    const monthStart = `${today.slice(0, 8)}01`;
    const methods = await tx.payment.groupBy({
      by: ["method"], where: { AND: [pay, { status: "CONFIRMED" }, { receivedOn: { gte: toDate(monthStart), lte: toDate(today) } }] }, _sum: { amountMinor: true }, _count: true,
    });
    const net = (a: { _sum: { subtotalMinor: bigint | null; discountMinor: bigint | null } }) => (a._sum.subtotalMinor ?? 0n) - (a._sum.discountMinor ?? 0n);
    const billed = net(billedAgg);
    const collected = billedAgg._sum.paidMinor ?? 0n;
    return {
      todayMinor: series.at(-1)!.netMinor,
      monthMinor: series.filter((s) => s.date >= monthStart).reduce((s, x) => s + x.netMinor, 0n) + (monthStart < from
        ? (await tx.payment.aggregate({ where: { AND: [pay, { status: "CONFIRMED" }, { receivedOn: { gte: toDate(monthStart), lt: toDate(from) } }] }, _sum: { amountMinor: true } }))._sum.amountMinor ?? 0n
        : 0n),
      currentYear: { billedMinor: billed, collectedMinor: collected, dueMinor: billed - collected, collectionRate: billed > 0n ? Number((collected * 10_000n) / billed) / 100 : null },
      outstandingMinor: net(openAgg) - (openAgg._sum.paidMinor ?? 0n),
      overdue: { minor: net(overdueAgg) - (overdueAgg._sum.paidMinor ?? 0n), invoices: overdueAgg._count, students: overdueStudents },
      series,
      byMethod: methods.map((m) => ({ method: m.method, count: m._count, minor: m._sum.amountMinor ?? 0n })),
    };
  }

  private async attendance(tx: AppTx, p: Principal, today: string) {
    // Supervisors see their scope; a teacher sees only the sections they teach.
    const supervisor = can(p, "attendance.correct");
    let where: Prisma.AttendanceSessionWhereInput;
    if (supervisor) {
      const scope = institutionCampusFilter(p, "attendance.correct");
      where = scope ? { OR: [{ campusId: { in: scope.campusIds } }, { campus: { institutionId: { in: scope.institutionIds } } }] } : {};
    } else {
      const mine = await myTeachingSections(tx, p.userId, toDate(today));
      where = { sectionId: { in: [...new Set(mine.map((m) => m.sectionId))] } };
    }
    const from = addDays(today, -6);
    const sessions = await tx.attendanceSession.findMany({
      where: { AND: [where, { subjectId: null, status: "SUBMITTED", date: { gte: toDate(from), lte: toDate(today) } }] },
      select: { date: true, sectionId: true, records: { select: { status: true } } },
    });
    const byDay = new Map<string, { present: number; late: number; absent: number; excused: number }>();
    for (const s of sessions) {
      const d = fromDate(s.date)!;
      const c = byDay.get(d) ?? { present: 0, late: 0, absent: 0, excused: 0 };
      for (const r of s.records) c[r.status.toLowerCase() as keyof typeof c]++;
      byDay.set(d, c);
    }
    const series = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(from, i);
      const c = byDay.get(d);
      return { date: d, rate: c ? attendancePercent(c) : null, ...(c ?? { present: 0, late: 0, absent: 0, excused: 0 }) };
    });
    const sectionsToday = new Set(sessions.filter((s) => fromDate(s.date) === today).map((s) => s.sectionId)).size;
    return { scope: supervisor ? "institution" : "my-sections", today: series.at(-1)!, sectionsSubmittedToday: sectionsToday, series };
  }

  /** FR-046 / FR-047: my classes and today's periods with their attendance state. */
  private async teaching(tx: AppTx, p: Principal, today: string) {
    const mine = p.tenant!.teaching!;
    const ids = [...new Set(mine.map((t) => t.sectionId))];
    const sections = await tx.section.findMany({
      where: { id: { in: ids } },
      orderBy: [{ class: { sortOrder: "asc" } }, { name: "asc" }],
      select: { id: true, name: true, class: { select: { name: true, nameBn: true } }, _count: { select: { enrollments: { where: { status: "ACTIVE" } } } } },
    });
    const subjects = new Map((await tx.subject.findMany({ where: { id: { in: mine.flatMap((t) => t.subjectId ?? []) } }, select: { id: true, name: true, nameBn: true } })).map((s) => [s.id, s]));
    const daily = await tx.attendanceSession.findMany({ where: { sectionId: { in: ids }, date: toDate(today), subjectId: null }, select: { sectionId: true, status: true } });
    const entries = await tx.timetableEntry.findMany({
      where: { teacher: { employee: { userId: p.userId } }, academicYear: { isCurrent: true }, dayOfWeek: toDate(today).getUTCDay() },
      orderBy: { period: "asc" },
      select: { period: true, sectionId: true, subject: { select: { id: true, name: true, nameBn: true } }, room: { select: { code: true } }, section: { select: { name: true, class: { select: { name: true, nameBn: true, institutionId: true } } } } },
    });
    const times = new Map((await tx.period.findMany({ where: { institutionId: { in: entries.map((e) => e.section.class.institutionId) } } })).map((x) => [`${x.institutionId}:${x.number}`, x]));
    return {
      classes: sections.map((s) => ({
        sectionId: s.id, name: s.name, class: s.class, students: s._count.enrollments,
        classTeacher: mine.some((t) => t.sectionId === s.id && t.role === "CLASS_TEACHER"),
        subjects: mine.filter((t) => t.sectionId === s.id && t.subjectId).map((t) => subjects.get(t.subjectId!)).filter((x) => !!x),
        attendance: daily.find((d) => d.sectionId === s.id)?.status ?? null,
      })),
      today: entries.map((e) => { const x = times.get(`${e.section.class.institutionId}:${e.period}`); return { ...e, startTime: x?.startTime ?? null, endTime: x?.endTime ?? null }; }),
    };
  }

  private async enrollment(tx: AppTx, p: Principal, today: string) {
    const scope = studentScopeWhere(p, "student.read");
    const active = await tx.student.count({ where: { AND: [scope, { status: "ACTIVE" }] } });
    const monthStart = `${today.slice(0, 8)}01`;
    const admittedThisMonth = await tx.student.count({ where: { AND: [scope, { admissionDate: { gte: toDate(monthStart) } }] } });
    const byClass = await tx.enrollment.groupBy({ by: ["classId"], where: { status: "ACTIVE", student: scope }, _count: true });
    const classes = await tx.schoolClass.findMany({ where: { id: { in: byClass.map((b) => b.classId) } }, select: { id: true, name: true, nameBn: true, sortOrder: true } });
    const cls = new Map(classes.map((c) => [c.id, c]));
    return {
      active,
      admittedThisMonth,
      byClass: byClass
        .map((b) => ({ classId: b.classId, name: cls.get(b.classId)?.name ?? "—", nameBn: cls.get(b.classId)?.nameBn ?? null, sortOrder: cls.get(b.classId)?.sortOrder ?? 0, count: b._count }))
        .sort((a, b) => a.sortOrder - b.sortOrder),
    };
  }
}
