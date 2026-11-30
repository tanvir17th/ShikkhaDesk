import { Injectable } from "@nestjs/common";
import { attendancePercent, type AttendanceStatus, type SaveAttendanceInput } from "@shikkhadesk/shared";
import type { z } from "zod";
import type { attendanceKeySchema, attendanceSummaryQuerySchema } from "@shikkhadesk/shared";
import { AuditService } from "../audit/audit.service.js";
import { AbsenceAlertsService } from "../communication/absence-alerts.service.js";
import { TenantSettingsService } from "../communication/tenant-settings.js";
import { hasTeachingAssignment, myTeachingSections } from "../academic/teaching-scope.js";
import { can } from "../authz/access-policy.js";
import type { Principal, ResourceScope } from "../authz/principal.js";
import { AppException } from "../common/app-exception.js";
import { fromDate, toDate, todayIso } from "../common/dates.js";
import type { AppTx } from "../database/prisma.factory.js";
import { TenantDb } from "../database/tenant-db.service.js";

type Key = z.infer<typeof attendanceKeySchema>;

@Injectable()
export class AttendanceService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
    private readonly alerts: AbsenceAlertsService,
  ) {}

  private async section(tx: AppTx, sectionId: string) {
    const s = await tx.section.findUnique({
      where: { id: sectionId },
      include: { class: { select: { id: true, code: true, name: true, nameBn: true, institutionId: true, institution: { select: { timezone: true } } } }, campus: { select: { id: true, name: true } } },
    });
    if (!s) throw new AppException("NOT_FOUND", "Section not found.");
    return s;
  }

  private scope(s: Awaited<ReturnType<AttendanceService["section"]>>): ResourceScope {
    return { institutionId: s.class.institutionId, campusId: s.campusId, sectionId: s.id };
  }

  /** Supervisors (attendance.correct over the section) or teachers assigned to the section/subject. */
  private async canRecord(tx: AppTx, p: Principal, s: Awaited<ReturnType<AttendanceService["section"]>>, subjectId: string | null | undefined, date: Date) {
    if (can(p, "attendance.correct", this.scope(s))) return true;
    if (!can(p, "attendance.record", this.scope(s))) return false;
    return hasTeachingAssignment(tx, p.userId, s.id, { subjectId, roles: subjectId ? ["SUBJECT_TEACHER"] : ["CLASS_TEACHER", "SUBJECT_TEACHER"], date });
  }

  private async yearFor(tx: AppTx, institutionId: string, date: Date) {
    const y = await tx.academicYear.findFirst({ where: { institutionId, startDate: { lte: date }, endDate: { gte: date } } });
    if (!y) throw new AppException("VALIDATION_FAILED", "This date isn’t inside any academic year.");
    return y;
  }

  /** Students on the section's roll for that date (enrolled on or before it, not yet left). */
  private roster(tx: AppTx, sectionId: string, academicYearId: string, date: Date) {
    return tx.enrollment.findMany({
      where: { sectionId, academicYearId, enrolledOn: { lte: date }, OR: [{ endedOn: null }, { endedOn: { gte: date } }] },
      orderBy: [{ rollNo: { sort: "asc", nulls: "last" } }, { student: { fullName: "asc" } }],
      select: { id: true, rollNo: true, student: { select: { id: true, studentNo: true, fullName: true, fullNameBn: true } } },
    });
  }

  private findSession(tx: AppTx, key: Key) {
    return tx.attendanceSession.findFirst({
      where: { sectionId: key.sectionId, date: toDate(key.date), subjectId: key.subjectId ?? null, period: key.period ?? null },
      include: { records: { include: { corrections: { orderBy: { correctedAt: "desc" } } } } },
    });
  }

  // ── Sections the user can take attendance for today ─────────────────────────
  async mySections(p: Principal) {
    return this.db.run(async (tx) => {
      const today = toDate(todayIso());
      const sections = await tx.section.findMany({
        where: { isActive: true },
        include: {
          class: { select: { id: true, code: true, name: true, nameBn: true, institutionId: true, sortOrder: true } },
          campus: { select: { id: true, name: true } },
          _count: { select: { enrollments: { where: { status: "ACTIVE" } } } },
        },
        orderBy: [{ class: { sortOrder: "asc" } }, { name: "asc" }],
      });
      const mine = await myTeachingSections(tx, p.userId, today);
      const out = [];
      for (const s of sections) {
        const scope = { institutionId: s.class.institutionId, campusId: s.campusId, sectionId: s.id };
        const assigned = mine.filter((a) => a.sectionId === s.id);
        const supervisor = can(p, "attendance.correct", scope);
        const readable = supervisor || can(p, "attendance.read", scope);
        if (!readable && !assigned.length) continue;
        if (!supervisor && !assigned.length && !can(p, "attendance.read", scope)) continue;
        out.push({
          id: s.id, name: s.name, nameBn: s.nameBn, class: s.class, campus: s.campus, students: s._count.enrollments,
          canRecord: supervisor || (assigned.length > 0 && can(p, "attendance.record", scope)),
          classTeacher: assigned.some((a) => a.role === "CLASS_TEACHER"),
          subjectIds: assigned.filter((a) => a.subjectId).map((a) => a.subjectId!),
        });
      }
      // Teachers see their own sections first.
      return out.sort((a, b) => Number(b.classTeacher) - Number(a.classTeacher) || Number(b.canRecord) - Number(a.canRecord));
    });
  }

  // ── Roster + existing session (FR-047) ──────────────────────────────────────
  async sheet(p: Principal, key: Key) {
    return this.db.run(async (tx) => {
      const s = await this.section(tx, key.sectionId);
      const date = toDate(key.date);
      const canRecord = await this.canRecord(tx, p, s, key.subjectId, date);
      if (!canRecord && !can(p, "attendance.read", this.scope(s))) throw new AppException("NOT_FOUND", "Section not found.");
      const year = await this.yearFor(tx, s.class.institutionId, date);
      const [students, session] = [await this.roster(tx, s.id, year.id, date), await this.findSession(tx, key)];
      const records = new Map(session?.records.map((r) => [r.studentId, r]) ?? []);
      return {
        section: { id: s.id, name: s.name, nameBn: s.nameBn, class: s.class, campus: s.campus },
        academicYear: { id: year.id, name: year.name },
        date: key.date,
        isFuture: key.date > todayIso(s.class.institution.timezone),
        session: session ? { id: session.id, status: session.status, submittedAt: session.submittedAt } : null,
        canRecord,
        canCorrect: canRecord || can(p, "attendance.correct", this.scope(s)),
        students: students.map((e) => {
          const r = records.get(e.student.id);
          return {
            enrollmentId: e.id, rollNo: e.rollNo, ...e.student,
            record: r ? { id: r.id, status: r.status, remark: r.remark, corrections: r.corrections.map((c) => ({ from: c.fromStatus, to: c.toStatus, reason: c.reason, at: c.correctedAt })) } : null,
          };
        }),
      };
    });
  }

  // ── Save / submit ───────────────────────────────────────────────────────────
  async save(p: Principal, input: SaveAttendanceInput) {
    const out = await this.db.run(async (tx) => {
      const s = await this.section(tx, input.sectionId);
      const date = toDate(input.date);
      if (input.date > todayIso(s.class.institution.timezone)) throw new AppException("VALIDATION_FAILED", "Attendance can’t be taken for a future date.");
      if (!(await this.canRecord(tx, p, s, input.subjectId, date))) {
        throw new AppException("FORBIDDEN", "You can only take attendance for classes you’re assigned to.");
      }
      if (input.subjectId && !(await tx.classSubject.findFirst({ where: { classId: s.classId, subjectId: input.subjectId } }))) {
        throw new AppException("VALIDATION_FAILED", "This subject isn’t taught in the section’s class.");
      }
      const year = await this.yearFor(tx, s.class.institutionId, date);
      const roster = await this.roster(tx, s.id, year.id, date);
      const byStudent = new Map(roster.map((e) => [e.student.id, e]));
      const unknown = input.records.filter((r) => !byStudent.has(r.studentId));
      if (unknown.length) throw new AppException("VALIDATION_FAILED", `${unknown.length} student(s) aren’t on this section’s roll for that date.`);
      if (input.submit && input.records.length !== roster.length) {
        throw new AppException("VALIDATION_FAILED", `Mark every student before submitting (${input.records.length}/${roster.length}).`);
      }

      let session = await this.findSession(tx, input);
      if (session?.status === "SUBMITTED") {
        throw new AppException("CONFLICT", "Attendance for this class was already submitted. Use a correction to change a record.");
      }
      session ??= await tx.attendanceSession.create({
        data: {
          tenantId: s.tenantId, academicYearId: year.id, campusId: s.campusId, classId: s.classId, sectionId: s.id,
          subjectId: input.subjectId ?? null, period: input.period ?? null, date, takenById: p.userId,
        },
        include: { records: { include: { corrections: true } } },
      });
      const existing = new Map(session.records.map((r) => [r.studentId, r]));
      const toCreate = input.records.filter((r) => !existing.has(r.studentId));
      if (toCreate.length) {
        await tx.attendanceRecord.createMany({
          data: toCreate.map((r) => ({ tenantId: s.tenantId, sessionId: session.id, studentId: r.studentId, enrollmentId: byStudent.get(r.studentId)!.id, status: r.status, remark: r.remark ?? null })),
        });
      }
      for (const r of input.records) {
        const e = existing.get(r.studentId);
        if (e && (e.status !== r.status || (e.remark ?? null) !== (r.remark ?? null))) {
          await tx.attendanceRecord.update({ where: { id: e.id }, data: { status: r.status, remark: r.remark ?? null } });
        }
      }
      if (input.submit) {
        await tx.attendanceSession.update({ where: { id: session.id }, data: { status: "SUBMITTED", submittedAt: new Date(), takenById: p.userId } });
      }
      const counts = input.records.reduce<Record<string, number>>((m, r) => ((m[r.status] = (m[r.status] ?? 0) + 1), m), {});
      await this.audit.inTenant(tx, {
        tenantId: s.tenantId,
        action: input.submit ? "attendance.submitted" : "attendance.saved",
        targetType: "attendance_session",
        targetId: session.id,
        metadata: { sectionId: s.id, date: input.date, subjectId: input.subjectId ?? null, counts },
      });
      // FR-052: a submitted DAILY roll call with absentees alerts guardians — if the tenant opted in.
      const alert = input.submit && !input.subjectId && (counts.ABSENT ?? 0) > 0 && (await TenantSettingsService.read(tx, s.tenantId)).notifyGuardianOnAbsence;
      return { sessionId: session.id, status: input.submit ? "SUBMITTED" : "DRAFT", counts, alert, tenantId: s.tenantId };
    });
    // Enqueued only after the submit committed: the worker always sees the final roll call.
    const guardiansAlerted = out.alert ? await this.alerts.enqueue({ tenantId: out.tenantId, sessionId: out.sessionId }) : false;
    return { sessionId: out.sessionId, status: out.status, counts: out.counts, guardiansAlerted };
  }

  // ── Subject / period slots for a day (FR-047) ──────────────────────────────
  /**
   * The section's timetable for that weekday, each slot with whether the caller may take
   * attendance for it and the state of its session; plus the class's subjects for an
   * off-timetable (substitution / extra) period.
   */
  async slots(p: Principal, q: { sectionId: string; date: string }) {
    return this.db.run(async (tx) => {
      const s = await this.section(tx, q.sectionId);
      const date = toDate(q.date);
      const supervisor = can(p, "attendance.correct", this.scope(s));
      const mine = (await myTeachingSections(tx, p.userId, date)).filter((a) => a.sectionId === s.id);
      if (!supervisor && !mine.length && !can(p, "attendance.read", this.scope(s))) throw new AppException("NOT_FOUND", "Section not found.");
      const records = can(p, "attendance.record", this.scope(s));
      const mySubjects = new Set(mine.filter((a) => a.role === "SUBJECT_TEACHER" && a.subjectId).map((a) => a.subjectId!));
      const canRecordSubject = (subjectId: string) => supervisor || (records && mySubjects.has(subjectId));
      const year = await this.yearFor(tx, s.class.institutionId, date);
      const [entries, periods, sessions, classSubjects] = [
        await tx.timetableEntry.findMany({
          where: { sectionId: s.id, academicYearId: year.id, dayOfWeek: date.getUTCDay() },
          orderBy: { period: "asc" },
          select: { period: true, subject: { select: { id: true, code: true, name: true, nameBn: true } }, teacher: { select: { employee: { select: { fullName: true, fullNameBn: true, userId: true } } } } },
        }),
        await tx.period.findMany({ where: { institutionId: s.class.institutionId }, select: { number: true, startTime: true, endTime: true, label: true, isBreak: true } }),
        await tx.attendanceSession.findMany({ where: { sectionId: s.id, date, subjectId: { not: null } }, select: { id: true, subjectId: true, period: true, status: true, _count: { select: { records: true } } } }),
        await tx.classSubject.findMany({ where: { classId: s.classId }, orderBy: [{ sortOrder: "asc" }], select: { subject: { select: { id: true, code: true, name: true, nameBn: true } } } }),
      ];
      const time = new Map(periods.map((x) => [x.number, x]));
      const sessionFor = (subjectId: string, period: number | null) => {
        const x = sessions.find((y) => y.subjectId === subjectId && y.period === period);
        return x ? { id: x.id, status: x.status, records: x._count.records } : null;
      };
      const slots = entries.map((e) => ({
        period: e.period,
        startTime: time.get(e.period)?.startTime ?? null,
        endTime: time.get(e.period)?.endTime ?? null,
        subject: e.subject,
        teacher: e.teacher ? { fullName: e.teacher.employee.fullName, fullNameBn: e.teacher.employee.fullNameBn, isMe: e.teacher.employee.userId === p.userId } : null,
        canRecord: canRecordSubject(e.subject.id),
        session: sessionFor(e.subject.id, e.period),
      }));
      const onTimetable = new Set(entries.map((e) => `${e.subject.id}:${e.period}`));
      return {
        date: q.date,
        dayOfWeek: date.getUTCDay(),
        slots,
        periods: [...time.values()].filter((x) => !x.isBreak).map((x) => x.number).sort((a, b) => a - b),
        subjects: classSubjects.map((c) => ({ ...c.subject, canRecord: canRecordSubject(c.subject.id) })),
        // Sessions taken outside the timetable (substitutions, extra classes).
        extra: sessions
          .filter((x) => !onTimetable.has(`${x.subjectId}:${x.period}`))
          .map((x) => ({ period: x.period, subject: classSubjects.find((c) => c.subject.id === x.subjectId)?.subject ?? null, session: { id: x.id, status: x.status, records: x._count.records } })),
      };
    });
  }

  // ── Correction (FR-050, BR-007) ─────────────────────────────────────────────
  async correct(p: Principal, recordId: string, input: { status: AttendanceStatus; reason: string }) {
    return this.db.run(async (tx) => {
      const r = await tx.attendanceRecord.findUnique({ where: { id: recordId }, include: { session: true } });
      if (!r) throw new AppException("NOT_FOUND", "Attendance record not found.");
      const s = await this.section(tx, r.session.sectionId);
      if (!(await this.canRecord(tx, p, s, r.session.subjectId, r.session.date)) && !can(p, "attendance.correct", this.scope(s))) {
        throw new AppException("FORBIDDEN", "You can’t correct attendance for this class.");
      }
      if (r.session.status !== "SUBMITTED") throw new AppException("CONFLICT", "This attendance isn’t submitted yet — just change it and save.");
      if (r.status === input.status) throw new AppException("VALIDATION_FAILED", "The record already has this status.");
      // The trigger on attendance_corrections applies the change; history can't be skipped.
      const c = await tx.attendanceCorrection.create({
        data: { tenantId: r.tenantId, recordId: r.id, fromStatus: r.status, toStatus: input.status, reason: input.reason, correctedById: p.userId },
      });
      await this.audit.inTenant(tx, {
        tenantId: r.tenantId,
        action: "attendance.corrected",
        targetType: "attendance_record",
        targetId: r.id,
        metadata: { studentId: r.studentId, date: fromDate(r.session.date), from: r.status, to: input.status, reason: input.reason, correctionId: c.id },
      });
      return { recordId: r.id, status: input.status, correctionId: c.id };
    });
  }

  // ── Summaries (FR-051) ──────────────────────────────────────────────────────
  async summary(p: Principal, q: z.infer<typeof attendanceSummaryQuerySchema>) {
    return this.db.run(async (tx) => {
      const s = await this.section(tx, q.sectionId);
      if (!can(p, "attendance.read", this.scope(s)) && !(await this.canRecord(tx, p, s, q.subjectId, toDate(q.to)))) {
        throw new AppException("NOT_FOUND", "Section not found.");
      }
      const from = toDate(q.from);
      const to = toDate(q.to);
      const sessionWhere = { sectionId: s.id, status: "SUBMITTED" as const, date: { gte: from, lte: to }, subjectId: q.subjectId ?? null };
      const sessions = await tx.attendanceSession.findMany({ where: sessionWhere, select: { id: true, date: true }, orderBy: { date: "asc" } });
      const grouped = await tx.attendanceRecord.groupBy({ by: ["studentId", "status"], where: { session: sessionWhere }, _count: { _all: true } });
      const daily = await tx.attendanceRecord.groupBy({ by: ["sessionId", "status"], where: { session: sessionWhere }, _count: { _all: true } });
      const students = await tx.enrollment.findMany({
        where: { sectionId: s.id, enrolledOn: { lte: to }, OR: [{ endedOn: null }, { endedOn: { gte: from } }] },
        orderBy: [{ rollNo: { sort: "asc", nulls: "last" } }],
        select: { rollNo: true, student: { select: { id: true, studentNo: true, fullName: true, fullNameBn: true } } },
      });
      const blank = () => ({ present: 0, absent: 0, late: 0, excused: 0 });
      const per = new Map<string, ReturnType<typeof blank>>();
      for (const g of grouped) {
        const c = per.get(g.studentId) ?? blank();
        c[g.status.toLowerCase() as keyof ReturnType<typeof blank>] += g._count._all;
        per.set(g.studentId, c);
      }
      const perSession = new Map<string, ReturnType<typeof blank>>();
      for (const g of daily) {
        const c = perSession.get(g.sessionId) ?? blank();
        c[g.status.toLowerCase() as keyof ReturnType<typeof blank>] += g._count._all;
        perSession.set(g.sessionId, c);
      }
      const total = [...per.values()].reduce((t, c) => ({ present: t.present + c.present, absent: t.absent + c.absent, late: t.late + c.late, excused: t.excused + c.excused }), blank());
      return {
        section: { id: s.id, name: s.name, class: s.class, campus: s.campus },
        from: q.from,
        to: q.to,
        sessions: sessions.length,
        overallPercent: attendancePercent(total),
        students: students.map((e) => {
          const c = per.get(e.student.id) ?? blank();
          return { ...e.student, rollNo: e.rollNo, ...c, percent: attendancePercent(c) };
        }),
        days: sessions.map((x) => {
          const c = perSession.get(x.id) ?? blank();
          return { date: fromDate(x.date), ...c, percent: attendancePercent(c) };
        }),
      };
    });
  }

  /** Per-student summary for the profile (current or given academic year). */
  async studentSummary(p: Principal, studentId: string, academicYearId?: string) {
    return this.db.run(async (tx) => {
      const enrollment = await tx.enrollment.findFirst({
        where: { studentId, ...(academicYearId ? { academicYearId } : { status: "ACTIVE" }) },
        include: { section: { include: { class: true } }, academicYear: true },
      });
      if (!enrollment) return null;
      if (!can(p, "attendance.read", { institutionId: enrollment.section.class.institutionId, campusId: enrollment.section.campusId, sectionId: enrollment.sectionId }) && !can(p, "student.read", { institutionId: enrollment.section.class.institutionId, campusId: enrollment.section.campusId, sectionId: enrollment.sectionId })) {
        throw new AppException("NOT_FOUND", "Student not found.");
      }
      const grouped = await tx.attendanceRecord.groupBy({
        by: ["status"],
        where: { studentId, enrollmentId: enrollment.id, session: { status: "SUBMITTED", subjectId: null } },
        _count: { _all: true },
      });
      const c = { present: 0, absent: 0, late: 0, excused: 0 };
      for (const g of grouped) c[g.status.toLowerCase() as keyof typeof c] = g._count._all;
      return { academicYear: { id: enrollment.academicYear.id, name: enrollment.academicYear.name }, ...c, percent: attendancePercent(c) };
    });
  }
}
