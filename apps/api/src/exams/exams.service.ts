import { Injectable } from "@nestjs/common";
import {
  componentsSchema,
  computeStudentResult,
  rankResults,
  RESULT_TRANSITIONS,
  type CreateExamInput,
  type EngineBand,
  type EngineMark,
  type EngineSubject,
  type ResultStatus,
  type StudentOutcome,
  type SubjectOutcome,
} from "@shikkhadesk/shared";
import type { z } from "zod";
import type { markEntrySchema, resultRevisionSchema, resultTransitionSchema } from "@shikkhadesk/shared";
import { NotificationsService } from "../communication/notifications.service.js";
import { DocumentsService } from "../pdf/documents.service.js";
import type { PdfLang } from "../pdf/templates.js";
import { AuditService } from "../audit/audit.service.js";
import { hasTeachingAssignment } from "../academic/teaching-scope.js";
import { can, onlyAssignmentBound, taughtSectionIds } from "../authz/access-policy.js";
import { visibleInstitutionIds } from "../authz/institution-scope.js";
import type { Principal } from "../authz/principal.js";
import { assertCan } from "../authz/scope.js";
import { AppException } from "../common/app-exception.js";
import { fromDate, toDate, todayIso } from "../common/dates.js";
import { serialize } from "../common/serialize.js";
import type { AppTx } from "../database/prisma.factory.js";
import { TenantDb } from "../database/tenant-db.service.js";
import { Prisma } from "../generated/prisma/client.js";
import { loadStudentFor } from "../students/student-access.js";

const num = (d: Prisma.Decimal | null | undefined) => (d == null ? null : d.toNumber());

@Injectable()
export class ExamsService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly documents: DocumentsService,
  ) {}

  // ── Setup (FR-053/054) ──────────────────────────────────────────────────────
  async create(p: Principal, input: CreateExamInput) {
    assertCan(p, "exam.manage", { institutionId: input.institutionId });
    return this.db.run(async (tx) => {
      const tenantId = p.tenant!.tenantId;
      const year = await tx.academicYear.findUnique({ where: { id: input.academicYearId } });
      if (!year || year.institutionId !== input.institutionId) throw new AppException("VALIDATION_FAILED", "Choose an academic year of this institution.");
      if (toDate(input.startDate) < year.startDate || toDate(input.endDate) > year.endDate) throw new AppException("VALIDATION_FAILED", "Exam dates must fall within the academic year.");
      if (input.termId && !(await tx.term.findFirst({ where: { id: input.termId, academicYearId: year.id } }))) throw new AppException("VALIDATION_FAILED", "The term belongs to another year.");
      const scale = await tx.gradingScale.findUnique({ where: { id: input.gradingScaleId }, include: { versions: { where: { status: "PUBLISHED" } } } });
      if (!scale || scale.institutionId !== input.institutionId) throw new AppException("VALIDATION_FAILED", "Choose a grading scale of this institution.");
      // BR-005: pin the version published right now; later grading changes never reach this exam.
      const version = scale.versions[0];
      if (!version) throw new AppException("CONFLICT", "Publish a version of this grading scale before creating exams.");
      const classes = await tx.schoolClass.findMany({ where: { id: { in: input.classIds }, institutionId: input.institutionId }, include: { subjects: { orderBy: { sortOrder: "asc" } } } });
      if (classes.length !== input.classIds.length) throw new AppException("VALIDATION_FAILED", "Every class must belong to this institution.");
      const empty = classes.find((c) => !c.subjects.length);
      if (empty) throw new AppException("VALIDATION_FAILED", `${empty.name} has no subjects mapped yet.`);

      const exam = await tx.exam.create({
        data: {
          tenantId, institutionId: input.institutionId, academicYearId: year.id, termId: input.termId ?? null, code: input.code,
          name: input.name, nameBn: input.nameBn, startDate: toDate(input.startDate), endDate: toDate(input.endDate),
          gradingVersionId: version.id, createdById: p.userId,
        },
      });
      for (const c of classes) {
        const ec = await tx.examClass.create({ data: { tenantId, examId: exam.id, classId: c.id } });
        for (const cs of c.subjects) {
          const es = await tx.examSubject.create({ data: { tenantId, examClassId: ec.id, subjectId: cs.subjectId, isOptional: cs.isOptional, sortOrder: cs.sortOrder } });
          await tx.assessmentComponent.createMany({
            data: input.components.map((comp, i) => ({ tenantId, examSubjectId: es.id, code: comp.code, name: comp.name, maxMarks: comp.maxMarks, passMarks: comp.passMarks ?? null, weight: comp.weight, sortOrder: i })),
          });
        }
      }
      await this.audit.inTenant(tx, { tenantId, action: "exam.created", targetType: "exam", targetId: exam.id, metadata: { code: exam.code, classes: classes.length, gradingVersionId: version.id, gradingVersion: version.version } });
      return { id: exam.id, gradingVersion: version.version };
    });
  }

  async list(p: Principal, academicYearId?: string) {
    return this.db.run(async (tx) => {
      const visible = await visibleInstitutionIds(tx, p, "exam.read");
      const taught = taughtSectionIds(p, "exam.read");
      const taughtClass = { class: { sections: { some: { id: { in: taught } } } } };
      const exams = await tx.exam.findMany({
        where: { ...(academicYearId ? { academicYearId } : {}), ...(visible ? { OR: [{ institutionId: { in: visible } }, ...(taught.length ? [{ classes: { some: taughtClass } }] : [])] } : {}) },
        orderBy: { startDate: "desc" },
        include: {
          academicYear: { select: { id: true, name: true } },
          term: { select: { id: true, name: true, nameBn: true } },
          gradingVersion: { select: { version: true, gradingScale: { select: { code: true, name: true } } } },
          classes: { include: { class: { select: { id: true, code: true, name: true, nameBn: true, sortOrder: true } }, _count: { select: { results: true } } } },
        },
      });
      // Teachers see only the classes they teach within an exam.
      const mine = new Set((await tx.section.findMany({ where: { id: { in: taught } }, select: { classId: true } })).map((x) => x.classId));
      return serialize(exams.map((e) => ({ ...e, classes: e.classes.filter((c) => !visible || visible.includes(e.institutionId) || mine.has(c.classId)).sort((a, b) => a.class.sortOrder - b.class.sortOrder) })));
    });
  }

  private async loadExamClass(tx: AppTx, p: Principal, examClassId: string) {
    const ec = await tx.examClass.findUnique({
      where: { id: examClassId },
      include: {
        exam: { include: { gradingVersion: { include: { bands: true, gradingScale: true } }, institution: true, academicYear: true } },
        class: { include: { sections: { where: { isActive: true }, orderBy: { name: "asc" }, include: { campus: { select: { id: true, name: true } } } } } },
        subjects: { orderBy: { sortOrder: "asc" }, include: { subject: true, components: { orderBy: { sortOrder: "asc" } } } },
      },
    });
    if (!ec) throw new AppException("NOT_FOUND", "Exam class not found.");
    const institutionId = ec.exam.institutionId;
    if (!this.visibleSections(p, ec).length && !can(p, "exam.read", { institutionId })) throw new AppException("NOT_FOUND", "Exam class not found.");
    return ec;
  }

  /** Sections of the exam class whose student data the caller may see. */
  private visibleSections<S extends { id: string; campusId: string }>(p: Principal, ec: { exam: { institutionId: string }; class: { sections: S[] } }): S[] {
    return ec.class.sections.filter((s) => can(p, "exam.read", { institutionId: ec.exam.institutionId, campusId: s.campusId, sectionId: s.id }));
  }
  /** null = whole class (institution-wide reader). */
  private sectionFilter(p: Principal, ec: Parameters<ExamsService["visibleSections"]>[1]): string[] | null {
    return can(p, "exam.read", { institutionId: ec.exam.institutionId }) ? null : this.visibleSections(p, ec).map((s) => s.id);
  }

  /** Enrollments that sit this exam: in the class during the exam year, not ended before it began. */
  private roster(tx: AppTx, ec: { classId: string; exam: { academicYearId: string; startDate: Date } }, sectionId?: string) {
    return tx.enrollment.findMany({
      where: { classId: ec.classId, academicYearId: ec.exam.academicYearId, ...(sectionId ? { sectionId } : {}), OR: [{ endedOn: null }, { endedOn: { gte: ec.exam.startDate } }] },
      orderBy: [{ section: { name: "asc" } }, { rollNo: { sort: "asc", nulls: "last" } }],
      select: { id: true, rollNo: true, sectionId: true, section: { select: { name: true } }, student: { select: { id: true, studentNo: true, fullName: true, fullNameBn: true } } },
    });
  }

  private engineSubjects(ec: Awaited<ReturnType<ExamsService["loadExamClass"]>>): EngineSubject[] {
    return ec.subjects.map((s) => ({
      examSubjectId: s.id, subjectId: s.subjectId, code: s.subject.code, name: s.subject.name, isOptional: s.isOptional,
      components: s.components.map((c) => ({ id: c.id, code: c.code, maxMarks: c.maxMarks.toNumber(), passMarks: num(c.passMarks), weight: c.weight.toNumber() })),
    }));
  }

  private bands(ec: Awaited<ReturnType<ExamsService["loadExamClass"]>>): EngineBand[] {
    return ec.exam.gradingVersion.bands.map((b) => ({ letter: b.letter, minPercent: b.minPercent.toNumber(), gradePoint: b.gradePoint.toNumber(), isPass: b.isPass }));
  }

  async getExamClass(p: Principal, examClassId: string) {
    return this.db.run(async (tx) => {
      const ec = await this.loadExamClass(tx, p, examClassId);
      const only = this.sectionFilter(p, ec);
      const roster = (await this.roster(tx, ec)).filter((r) => !only || only.includes(r.sectionId));
      const sections = ec.class.sections.filter((s) => !only || only.includes(s.id));
      const componentIds = ec.subjects.flatMap((s) => s.components.map((c) => c.id));
      const counts = await tx.mark.groupBy({ by: ["componentId"], where: { componentId: { in: componentIds }, ...(only ? { enrollment: { sectionId: { in: only } } } : {}) }, _count: { _all: true } });
      const enterable: { sectionId: string; subjectId: string }[] = [];
      for (const s of sections) for (const x of ec.subjects) if (await this.canEnterMarks(tx, p, ec, s.id, x.subjectId)) enterable.push({ sectionId: s.id, subjectId: x.subjectId });
      const byComponent = new Map(counts.map((c) => [c.componentId, c._count._all]));
      const institutionId = ec.exam.institutionId;
      return {
        ...(serialize({ id: ec.id, resultStatus: ec.resultStatus, marksChangedAt: ec.marksChangedAt, resultsComputedAt: ec.resultsComputedAt, reviewedAt: ec.reviewedAt, approvedAt: ec.approvedAt, publishedAt: ec.publishedAt }) as object),
        exam: serialize({ id: ec.exam.id, code: ec.exam.code, name: ec.exam.name, nameBn: ec.exam.nameBn, startDate: ec.exam.startDate, endDate: ec.exam.endDate, academicYear: { id: ec.exam.academicYear.id, name: ec.exam.academicYear.name } }),
        grading: { scale: ec.exam.gradingVersion.gradingScale.name, version: ec.exam.gradingVersion.version, bands: this.bands(ec).sort((a, b) => b.minPercent - a.minPercent) },
        class: { id: ec.class.id, code: ec.class.code, name: ec.class.name, nameBn: ec.class.nameBn },
        sections: sections.map((s) => ({ id: s.id, name: s.name, nameBn: s.nameBn, campus: s.campus })),
        students: roster.length,
        subjects: ec.subjects.map((s) => ({
          id: s.id, subjectId: s.subjectId, code: s.subject.code, name: s.subject.name, nameBn: s.subject.nameBn, isOptional: s.isOptional,
          components: s.components.map((c) => ({ id: c.id, code: c.code, name: c.name, maxMarks: c.maxMarks.toNumber(), passMarks: num(c.passMarks), weight: c.weight.toNumber(), entered: byComponent.get(c.id) ?? 0 })),
          entered: s.components.reduce((n, c) => n + (byComponent.get(c.id) ?? 0), 0),
          expected: s.components.length * roster.length,
        })),
        // Exactly the (section, subject) pairs this person may enter marks for.
        enterable,
        can: {
          manage: can(p, "exam.manage", { institutionId }),
          compute: can(p, "result.approve", { institutionId }) || can(p, "exam.manage", { institutionId }),
          approve: can(p, "result.approve", { institutionId }),
          publish: can(p, "result.publish", { institutionId }),
        },
      };
    });
  }

  async updateComponents(p: Principal, examSubjectId: string, components: z.infer<typeof componentsSchema>) {
    return this.db.run(async (tx) => {
      const es = await tx.examSubject.findUnique({ where: { id: examSubjectId }, include: { examClass: { include: { exam: true } }, components: { include: { _count: { select: { marks: true } } } } } });
      if (!es) throw new AppException("NOT_FOUND", "Exam subject not found.");
      assertCan(p, "exam.manage", { institutionId: es.examClass.exam.institutionId });
      if (es.components.some((c) => c._count.marks > 0)) throw new AppException("CONFLICT", "Marks have been entered for this subject; its components can no longer change.");
      await tx.assessmentComponent.deleteMany({ where: { examSubjectId } });
      await tx.assessmentComponent.createMany({ data: components.map((c, i) => ({ tenantId: es.tenantId, examSubjectId, code: c.code, name: c.name, maxMarks: c.maxMarks, passMarks: c.passMarks ?? null, weight: c.weight, sortOrder: i })) });
      await this.audit.inTenant(tx, { tenantId: es.tenantId, action: "exam.components_set", targetType: "exam_subject", targetId: examSubjectId, metadata: { components: components.map((c) => `${c.code}:${c.maxMarks}@${c.weight}%`) } });
      return { examSubjectId, components: components.length };
    });
  }

  // ── Marks (FR-055/056) ──────────────────────────────────────────────────────
  private async canEnterMarks(tx: AppTx, p: Principal, ec: Awaited<ReturnType<ExamsService["loadExamClass"]>>, sectionId: string, subjectId: string) {
    const section = ec.class.sections.find((s) => s.id === sectionId);
    if (!section) return false;
    const scope = { institutionId: ec.exam.institutionId, campusId: section.campusId };
    if (can(p, "exam.manage", scope)) return true;
    if (!can(p, "marks.enter", scope)) return false;
    // Today, not the exam date: a replacement teacher can enter marks, the one replaced can't.
    return hasTeachingAssignment(tx, p.userId, sectionId, { subjectId, roles: ["SUBJECT_TEACHER"], date: toDate(todayIso()) });
  }

  async marksSheet(p: Principal, examClassId: string, sectionId: string, subjectId: string) {
    return this.db.run(async (tx) => {
      const ec = await this.loadExamClass(tx, p, examClassId);
      const es = ec.subjects.find((s) => s.subjectId === subjectId);
      if (!es) throw new AppException("NOT_FOUND", "This subject isn’t part of the exam.");
      const canEnter = await this.canEnterMarks(tx, p, ec, sectionId, subjectId);
      const section = ec.class.sections.find((s) => s.id === sectionId);
      // A subject teacher reads only their own subject's sheet; the class teacher reads them all.
      const teacherMayRead = !onlyAssignmentBound(p, "exam.read") || (p.tenant?.teaching ?? []).some((t) => t.sectionId === sectionId && (t.role === "CLASS_TEACHER" || t.subjectId === subjectId));
      if (!section || (!canEnter && (!teacherMayRead || !can(p, "exam.read", { institutionId: ec.exam.institutionId, campusId: section.campusId, sectionId })))) throw new AppException("NOT_FOUND", "Section not found.");
      const roster = await this.roster(tx, ec, sectionId);
      const marks = await tx.mark.findMany({ where: { componentId: { in: es.components.map((c) => c.id) }, studentId: { in: roster.map((r) => r.student.id) } } });
      const key = (s: string, c: string) => `${s}:${c}`;
      const byKey = new Map(marks.map((m) => [key(m.studentId, m.componentId), m]));
      return {
        status: ec.resultStatus,
        canEdit: canEnter && ec.resultStatus === "DRAFT",
        subject: { id: es.subjectId, code: es.subject.code, name: es.subject.name, nameBn: es.subject.nameBn, isOptional: es.isOptional },
        components: es.components.map((c) => ({ id: c.id, code: c.code, name: c.name, maxMarks: c.maxMarks.toNumber(), passMarks: num(c.passMarks), weight: c.weight.toNumber() })),
        students: roster.map((r) => ({
          ...r.student,
          rollNo: r.rollNo,
          marks: Object.fromEntries(es.components.map((c) => {
            const m = byKey.get(key(r.student.id, c.id));
            return [c.id, m ? { value: num(m.value), isAbsent: m.isAbsent } : null];
          })),
        })),
      };
    });
  }

  async saveMarks(p: Principal, examClassId: string, input: z.infer<typeof markEntrySchema>) {
    return this.db.run(async (tx) => {
      const ec = await this.loadExamClass(tx, p, examClassId);
      if (ec.resultStatus !== "DRAFT") throw new AppException("CONFLICT", `Marks are locked (${ec.resultStatus.toLowerCase()}). Published results change only through a revision.`);
      if (!(await this.canEnterMarks(tx, p, ec, input.sectionId, input.subjectId))) throw new AppException("FORBIDDEN", "You can only enter marks for subjects you teach in this section.");
      const es = ec.subjects.find((s) => s.subjectId === input.subjectId);
      if (!es) throw new AppException("NOT_FOUND", "This subject isn’t part of the exam.");
      const components = new Map(es.components.map((c) => [c.id, c]));
      const roster = new Map((await this.roster(tx, ec, input.sectionId)).map((r) => [r.student.id, r]));
      const issues: { path: string; message: string }[] = [];
      input.entries.forEach((e, i) => {
        const c = components.get(e.componentId);
        if (!c) issues.push({ path: `entries.${i}.componentId`, message: "Not a component of this subject" });
        else if (e.value != null && e.value > c.maxMarks.toNumber()) issues.push({ path: `entries.${i}.value`, message: `Max is ${c.maxMarks.toNumber()}` });
        if (!roster.has(e.studentId)) issues.push({ path: `entries.${i}.studentId`, message: "Student isn’t in this section" });
      });
      if (issues.length) throw new AppException("VALIDATION_FAILED", "Some marks are invalid.", issues);

      const existing = await tx.mark.findMany({ where: { componentId: { in: [...components.keys()] }, studentId: { in: [...roster.keys()] } } });
      const byKey = new Map(existing.map((m) => [`${m.studentId}:${m.componentId}`, m]));
      const changes: { s: string; c: string; from: string; to: string }[] = [];
      const fmt = (v: number | null, abs: boolean) => (abs ? "AB" : v == null ? "—" : String(v));
      for (const e of input.entries) {
        const prev = byKey.get(`${e.studentId}:${e.componentId}`);
        const prevLabel = prev ? fmt(num(prev.value), prev.isAbsent) : "—";
        const nextLabel = fmt(e.value, e.isAbsent);
        if (prevLabel === nextLabel) continue;
        if (e.value == null && !e.isAbsent) {
          if (prev) await tx.mark.delete({ where: { id: prev.id } });
        } else if (prev) {
          await tx.mark.update({ where: { id: prev.id }, data: { value: e.value, isAbsent: e.isAbsent, enteredById: p.userId } });
        } else {
          await tx.mark.create({ data: { tenantId: ec.tenantId, componentId: e.componentId, studentId: e.studentId, enrollmentId: roster.get(e.studentId)!.id, value: e.value, isAbsent: e.isAbsent, enteredById: p.userId } });
        }
        changes.push({ s: e.studentId, c: components.get(e.componentId)!.code, from: prevLabel, to: nextLabel });
      }
      if (changes.length) {
        // FR-055: every change is audited (old → new per student/component).
        await this.audit.inTenant(tx, {
          tenantId: ec.tenantId,
          action: "marks.saved",
          targetType: "exam_class",
          targetId: ec.id,
          metadata: { sectionId: input.sectionId, subject: es.subject.code, changes },
        });
      }
      return { saved: changes.length };
    });
  }

  // ── Results (FR-057) ────────────────────────────────────────────────────────
  private async outcomes(tx: AppTx, ec: Awaited<ReturnType<ExamsService["loadExamClass"]>>) {
    const roster = await this.roster(tx, ec);
    const subjects = this.engineSubjects(ec);
    const componentIds = subjects.flatMap((s) => s.components.map((c) => c.id));
    const marks = await tx.mark.findMany({ where: { componentId: { in: componentIds } } });
    const byStudent = new Map<string, Map<string, EngineMark>>();
    for (const m of marks) {
      const mm = byStudent.get(m.studentId) ?? new Map();
      mm.set(m.componentId, { value: num(m.value), isAbsent: m.isAbsent });
      byStudent.set(m.studentId, mm);
    }
    const bands = this.bands(ec);
    const opts = { maxGradePoint: ec.exam.gradingVersion.gradingScale.maxGradePoint.toNumber() };
    return roster.map((r) => ({ enrollment: r, outcome: computeStudentResult(subjects, byStudent.get(r.student.id) ?? new Map(), bands, opts) }));
  }

  async compute(p: Principal, examClassId: string) {
    return this.db.run(async (tx) => {
      const ec = await this.loadExamClass(tx, p, examClassId);
      const institutionId = ec.exam.institutionId;
      if (!can(p, "result.approve", { institutionId }) && !can(p, "exam.manage", { institutionId })) throw new AppException("FORBIDDEN", "You can’t compute results for this exam.");
      if (ec.resultStatus !== "DRAFT") throw new AppException("CONFLICT", "Results can only be recomputed while in draft.");
      const rows = await this.outcomes(tx, ec);
      const ranked = rankResults(rows.map((r) => ({ ...r, gpa: r.outcome.gpa, totalObtained: r.outcome.totalObtained, isPass: r.outcome.isPass && r.outcome.missing === 0 })));
      await tx.result.deleteMany({ where: { examClassId } });
      await tx.result.createMany({
        data: ranked.map((r) => ({
          tenantId: ec.tenantId, examClassId, studentId: r.enrollment.student.id, enrollmentId: r.enrollment.id, gradingVersionId: ec.exam.gradingVersionId,
          totalObtained: r.outcome.totalObtained, totalFull: r.outcome.totalFull, percentage: r.outcome.percentage, gpa: r.outcome.gpa,
          letter: r.outcome.letter, isPass: r.outcome.isPass, rank: r.outcome.missing ? null : r.rank, subjects: r.outcome.subjects as unknown as Prisma.InputJsonValue,
        })),
      });
      // DB clock, so the "results newer than marks" check in the trigger compares like with like.
      await tx.$executeRaw`UPDATE exam_classes SET results_computed_at = clock_timestamp() WHERE id = ${examClassId}::uuid`;
      const missing = rows.reduce((n, r) => n + r.outcome.missing, 0);
      await this.audit.inTenant(tx, { tenantId: ec.tenantId, action: "results.computed", targetType: "exam_class", targetId: examClassId, metadata: { students: rows.length, missingMarks: missing, gradingVersion: ec.exam.gradingVersion.version } });
      return { students: rows.length, passed: rows.filter((r) => r.outcome.isPass).length, missingMarks: missing };
    });
  }

  async results(p: Principal, examClassId: string) {
    return this.db.run(async (tx) => {
      const ec = await this.loadExamClass(tx, p, examClassId);
      const only = this.sectionFilter(p, ec);
      const rows = await tx.result.findMany({
        where: { examClassId, ...(only ? { enrollment: { sectionId: { in: only } } } : {}) },
        orderBy: [{ rank: { sort: "asc", nulls: "last" } }, { student: { fullName: "asc" } }],
        include: { student: { select: { id: true, studentNo: true, fullName: true, fullNameBn: true } }, enrollment: { select: { rollNo: true, section: { select: { name: true } } } } },
      });
      return { status: ec.resultStatus, results: serialize(rows) };
    });
  }

  // ── Workflow (FR-058) ───────────────────────────────────────────────────────
  async transition(p: Principal, examClassId: string, input: z.infer<typeof resultTransitionSchema>) {
    return this.db.run(async (tx) => {
      const ec = await this.loadExamClass(tx, p, examClassId);
      const institutionId = ec.exam.institutionId;
      const from = ec.resultStatus as ResultStatus;
      if (!RESULT_TRANSITIONS[from].includes(input.to)) throw new AppException("CONFLICT", `Results can’t move from ${from.toLowerCase()} to ${input.to.toLowerCase()}.`);
      assertCan(p, input.to === "PUBLISHED" ? "result.publish" : "result.approve", { institutionId });
      if (input.to === "DRAFT" && !input.reason) throw new AppException("VALIDATION_FAILED", "Say why the results are being reopened.", [{ path: "reason", message: "Required" }]);
      if (input.to === "REVIEWED") {
        const [roster, results] = [await this.roster(tx, ec), await tx.result.findMany({ where: { examClassId }, select: { subjects: true } })];
        if (results.length !== roster.length) throw new AppException("CONFLICT", "Compute results for every student before review.");
        const missing = results.reduce((n, r) => n + (r.subjects as unknown as { missing: number }[]).reduce((m, s) => m + s.missing, 0), 0);
        if (missing) throw new AppException("CONFLICT", `${missing} mark(s) are still missing. Enter them (or mark absent) and recompute.`);
      }
      const now = new Date();
      await tx.examClass.update({
        where: { id: examClassId },
        data: {
          resultStatus: input.to,
          ...(input.to === "REVIEWED" ? { reviewedById: p.userId, reviewedAt: now } : {}),
          ...(input.to === "APPROVED" ? { approvedById: p.userId, approvedAt: now } : {}),
          ...(input.to === "PUBLISHED" ? { publishedById: p.userId, publishedAt: now } : {}),
          ...(input.to === "DRAFT" ? { reviewedById: null, reviewedAt: null, approvedById: null, approvedAt: null } : {}),
        },
      });
      if (input.to === "PUBLISHED") {
        const students = (await tx.result.findMany({ where: { examClassId }, select: { studentId: true } })).map((r) => r.studentId);
        const portal = await this.notifications.portalUsersFor(tx, students);
        await this.notifications.notify(tx, ec.tenantId, [...portal.students, ...portal.guardians], {
          kind: "result", title: `Results published: ${ec.exam.name}`, link: "/portal/results",
        });
      }
      await this.audit.inTenant(tx, { tenantId: ec.tenantId, action: `results.${input.to.toLowerCase()}`, targetType: "exam_class", targetId: examClassId, metadata: { from, to: input.to, reason: input.reason ?? null } });
      return { id: examClassId, resultStatus: input.to };
    });
  }

  // ── Post-publication revision (FR-059) ──────────────────────────────────────
  async revise(p: Principal, examClassId: string, input: z.infer<typeof resultRevisionSchema>) {
    return this.db.run(async (tx) => {
      const ec = await this.loadExamClass(tx, p, examClassId);
      assertCan(p, "result.publish", { institutionId: ec.exam.institutionId });
      if (ec.resultStatus !== "PUBLISHED") throw new AppException("CONFLICT", "Only published results are revised; drafts are edited directly.");
      const result = await tx.result.findUnique({ where: { tenantId_examClassId_studentId: { tenantId: ec.tenantId, examClassId, studentId: input.studentId } } });
      if (!result) throw new AppException("NOT_FOUND", "No published result for this student.");
      const subjects = this.engineSubjects(ec);
      const components = new Map(subjects.flatMap((s) => s.components.map((c) => [c.id, c] as const)));
      for (const [i, m] of input.marks.entries()) {
        const c = components.get(m.componentId);
        if (!c) throw new AppException("VALIDATION_FAILED", "Not a component of this exam class.", [{ path: `marks.${i}.componentId`, message: "Unknown" }]);
        if (m.value != null && m.value > c.maxMarks) throw new AppException("VALIDATION_FAILED", `Max is ${c.maxMarks}.`, [{ path: `marks.${i}.value`, message: `Max is ${c.maxMarks}` }]);
      }
      const current = await tx.mark.findMany({ where: { studentId: input.studentId, componentId: { in: [...components.keys()] } } });
      const before = new Map<string, EngineMark>(current.map((m) => [m.componentId, { value: num(m.value), isAbsent: m.isAbsent }]));
      const after = new Map(before);
      for (const m of input.marks) after.set(m.componentId, { value: m.isAbsent ? null : m.value, isAbsent: m.isAbsent });
      const opts = { maxGradePoint: ec.exam.gradingVersion.gradingScale.maxGradePoint.toNumber() };
      const outcome: StudentOutcome = computeStudentResult(subjects, after, this.bands(ec), opts);
      const snapshot = (marks: Map<string, EngineMark>, r: { gpa: number; letter: string; isPass: boolean; totalObtained: number; percentage: number }) => ({
        marks: Object.fromEntries([...marks].map(([k, v]) => [components.get(k)?.code ? `${subjects.find((s) => s.components.some((c) => c.id === k))!.code}.${components.get(k)!.code}` : k, v.isAbsent ? "AB" : v.value])),
        gpa: r.gpa, letter: r.letter, isPass: r.isPass, totalObtained: r.totalObtained, percentage: r.percentage,
      });
      // 1) Append-only revision FIRST — the DB triggers only allow the edits below because it exists in this transaction.
      const revision = await tx.resultRevision.create({
        data: {
          tenantId: ec.tenantId, examClassId, resultId: result.id, studentId: input.studentId, revision: result.revision + 1, reason: input.reason, revisedById: p.userId,
          before: snapshot(before, { gpa: result.gpa.toNumber(), letter: result.letter, isPass: result.isPass, totalObtained: result.totalObtained.toNumber(), percentage: result.percentage.toNumber() }),
          after: snapshot(after, outcome),
        },
      });
      // 2) Apply the marks.
      for (const m of input.marks) {
        const prev = current.find((c) => c.componentId === m.componentId);
        if (prev) await tx.mark.update({ where: { id: prev.id }, data: { value: m.isAbsent ? null : m.value, isAbsent: m.isAbsent, enteredById: p.userId } });
        else await tx.mark.create({ data: { tenantId: ec.tenantId, componentId: m.componentId, studentId: input.studentId, enrollmentId: result.enrollmentId, value: m.isAbsent ? null : m.value, isAbsent: m.isAbsent, enteredById: p.userId } });
      }
      // 3) Update the result with the SAME pinned grading version. Ranks are a publication-time snapshot.
      await tx.result.update({
        where: { id: result.id },
        data: {
          totalObtained: outcome.totalObtained, totalFull: outcome.totalFull, percentage: outcome.percentage, gpa: outcome.gpa, letter: outcome.letter,
          isPass: outcome.isPass, subjects: outcome.subjects as unknown as Prisma.InputJsonValue, revision: result.revision + 1, computedAt: new Date(),
        },
      });
      await this.audit.inTenant(tx, {
        tenantId: ec.tenantId, action: "results.revised", targetType: "result", targetId: result.id,
        metadata: { studentId: input.studentId, revision: revision.revision, reason: input.reason, before: { gpa: result.gpa.toNumber(), letter: result.letter }, after: { gpa: outcome.gpa, letter: outcome.letter } },
      });
      return { revision: revision.revision, gpa: outcome.gpa, letter: outcome.letter };
    });
  }

  async revisions(p: Principal, examClassId: string) {
    return this.db.run(async (tx) => {
      const only = this.sectionFilter(p, await this.loadExamClass(tx, p, examClassId));
      return serialize(await tx.resultRevision.findMany({ where: { examClassId, ...(only ? { result: { enrollment: { sectionId: { in: only } } } } : {}) }, orderBy: { revisedAt: "desc" }, include: { student: { select: { fullName: true, studentNo: true } } } }));
    });
  }

  // ── Transcript / mark sheet (FR-060) ────────────────────────────────────────
  async transcript(p: Principal, studentId: string, examId?: string) {
    return this.db.run(async (tx) => {
      const student = await loadStudentFor(tx, p, studentId, "student.read");
      const staff = can(p, "result.approve", { institutionId: student.institutionId }) || can(p, "exam.manage", { institutionId: student.institutionId });
      return buildTranscript(tx, studentId, { examId, publishedOnly: !staff });
    });
  }

  /** Server-side PDF of the mark sheet(s). Generating an official document is audited. */
  async transcriptPdf(p: Principal, studentId: string, examId: string | undefined, lang: PdfLang) {
    const { data, logo } = await this.db.run(async (tx) => {
      const student = await loadStudentFor(tx, p, studentId, "student.read");
      const staff = can(p, "result.approve", { institutionId: student.institutionId }) || can(p, "exam.manage", { institutionId: student.institutionId });
      const data = await buildTranscript(tx, studentId, { examId, publishedOnly: !staff });
      if (!data.transcripts.length) throw new AppException("NOT_FOUND", "No results to print for this student.");
      await this.audit.inTenant(tx, {
        tenantId: student.tenantId, action: "document.generated", targetType: "student", targetId: studentId,
        metadata: { document: "transcript", format: "pdf", examId: examId ?? null, results: data.transcripts.length, unpublished: data.transcripts.filter((t) => t.status !== "PUBLISHED").length },
      });
      return { data, logo: await this.documents.logo(tx, data.institution.logoFileId) };
    });
    return { pdf: await this.documents.transcript(data, lang, logo), fileName: `transcript-${data.student.studentNo}.pdf` };
  }
}

/**
 * Mark-sheet data for one student (FR-060 staff view, FR-077 portal, PDF transcripts).
 * `publishedOnly` hides every result whose class result isn't PUBLISHED (BR-006) — the
 * portal ALWAYS passes true. Caller is responsible for the access check on the student.
 */
export async function buildTranscript(tx: AppTx, studentId: string, opts: { examId?: string; resultId?: string; publishedOnly: boolean }) {
  const examClass: Prisma.ExamClassWhereInput = {
    ...(opts.publishedOnly ? { resultStatus: "PUBLISHED" } : {}),
    ...(opts.examId ? { examId: opts.examId } : {}),
  };
  const results = await tx.result.findMany({
    where: { studentId, ...(opts.resultId ? { id: opts.resultId } : {}), examClass },
    orderBy: { computedAt: "desc" },
    include: {
      enrollment: { select: { rollNo: true, section: { select: { name: true, nameBn: true, campus: { select: { name: true } } } }, academicYear: { select: { name: true } } } },
      gradingVersion: { include: { bands: true, gradingScale: { select: { name: true, maxGradePoint: true } } } },
      examClass: { select: { id: true, resultStatus: true, publishedAt: true, class: { select: { name: true, nameBn: true } }, exam: { select: { id: true, code: true, name: true, nameBn: true, startDate: true, endDate: true } } } },
    },
  });
  const profile = await tx.student.findUniqueOrThrow({
    where: { id: studentId },
    select: { institutionId: true, fullName: true, fullNameBn: true, studentNo: true, dateOfBirth: true, guardians: { where: { isPrimary: true }, select: { guardian: { select: { fullName: true } } } } },
  });
  const inst = await tx.institution.findUniqueOrThrow({ where: { id: profile.institutionId }, select: { name: true, nameBn: true, eiin: true, addressLine: true, district: true, phone: true, email: true, logoFileId: true } });
  // Result rows keep a snapshot of subject codes/names; localised names come from the catalog.
  const outcomes = results.flatMap((r) => r.subjects as unknown as SubjectOutcome[]);
  const subjectIds = [...new Set(outcomes.map((s) => s.subjectId))];
  const componentIds = [...new Set(outcomes.flatMap((s) => s.components.map((c) => c.id)))];
  const subjectNames = Object.fromEntries((await tx.subject.findMany({ where: { id: { in: subjectIds } }, select: { id: true, name: true, nameBn: true } })).map((s) => [s.id, { name: s.name, nameBn: s.nameBn }]));
  const componentNames = Object.fromEntries((await tx.assessmentComponent.findMany({ where: { id: { in: componentIds } }, select: { id: true, name: true } })).map((c) => [c.id, c.name]));
  return {
    institution: inst,
    subjectNames,
    componentNames,
    student: { fullName: profile.fullName, fullNameBn: profile.fullNameBn, studentNo: profile.studentNo, dateOfBirth: fromDate(profile.dateOfBirth), guardianName: profile.guardians[0]?.guardian.fullName ?? null },
    transcripts: results.map((r) => ({
      ...(serialize({
        resultId: r.id, gpa: r.gpa, letter: r.letter, isPass: r.isPass, rank: r.rank, totalObtained: r.totalObtained, totalFull: r.totalFull,
        percentage: r.percentage, revision: r.revision, computedAt: r.computedAt,
      }) as { resultId: string; gpa: number; letter: string; isPass: boolean; rank: number | null; totalObtained: number; totalFull: number; percentage: number; revision: number; computedAt: string }),
      status: r.examClass.resultStatus,
      publishedAt: r.examClass.publishedAt,
      exam: serialize(r.examClass.exam) as { id: string; code: string; name: string; nameBn: string | null; startDate: string; endDate: string },
      class: r.examClass.class,
      section: r.enrollment.section,
      rollNo: r.enrollment.rollNo,
      academicYear: r.enrollment.academicYear.name,
      subjects: r.subjects as unknown as SubjectOutcome[],
      grading: {
        scale: r.gradingVersion.gradingScale.name, version: r.gradingVersion.version, maxGradePoint: r.gradingVersion.gradingScale.maxGradePoint.toNumber(),
        bands: r.gradingVersion.bands.map((b) => ({ letter: b.letter, minPercent: b.minPercent.toNumber(), gradePoint: b.gradePoint.toNumber(), isPass: b.isPass })).sort((a, b) => b.minPercent - a.minPercent),
      },
    })),
  };
}
export type TranscriptData = Awaited<ReturnType<typeof buildTranscript>>;
