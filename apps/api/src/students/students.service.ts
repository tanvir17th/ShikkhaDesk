import { Injectable } from "@nestjs/common";
import {
  STUDENT_TRANSITIONS,
  type CreateStudentInput,
  type StudentListQuery,
  type StudentStatus,
} from "@shikkhadesk/shared";
import type { z } from "zod";
import type { guardianLinkSchema, promoteSchema, studentStatusChangeSchema, updateStudentSchema } from "@shikkhadesk/shared";
import { AuditService } from "../audit/audit.service.js";
import { can } from "../authz/access-policy.js";
import type { Principal } from "../authz/principal.js";
import { assertCan } from "../authz/scope.js";
import { AppException } from "../common/app-exception.js";
import { formatStudentNo, nextNumber } from "../common/counters.js";
import { toDate } from "../common/dates.js";
import { serialize } from "../common/serialize.js";
import type { AppTx } from "../database/prisma.factory.js";
import { TenantDb } from "../database/tenant-db.service.js";
import { FilesService } from "../files/files.service.js";
import type { EnrollmentStatus, Prisma } from "../generated/prisma/client.js";
import { loadStudentFor, redactSensitive, studentScopeWhere } from "./student-access.js";

type GuardianLink = z.infer<typeof guardianLinkSchema>;

/** When a student leaves ACTIVE, their open enrollment closes with the matching outcome. */
const CLOSE_AS: Partial<Record<StudentStatus, EnrollmentStatus>> = {
  TRANSFERRED: "TRANSFERRED_OUT",
  WITHDRAWN: "WITHDRAWN",
  GRADUATED: "COMPLETED",
};

@Injectable()
export class StudentsService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
    private readonly files: FilesService,
  ) {}

  // ── Directory (FR-033) ──────────────────────────────────────────────────────
  async list(p: Principal, q: StudentListQuery) {
    const enrollmentFilter: Prisma.EnrollmentWhereInput = {
      ...(q.academicYearId ? { academicYearId: q.academicYearId } : { status: "ACTIVE" }),
      ...(q.classId ? { classId: q.classId } : {}),
      ...(q.sectionId ? { sectionId: q.sectionId } : {}),
      ...(q.campusId ? { section: { campusId: q.campusId } } : {}),
    };
    const hasPlacementFilter = !!(q.academicYearId || q.classId || q.sectionId || q.campusId);
    const term = q.q?.replace(/[\s-]/g, "");
    const where: Prisma.StudentWhereInput = {
      AND: [
        studentScopeWhere(p, "student.read"),
        q.status?.length ? { status: { in: q.status } } : { status: { not: "ARCHIVED" } },
        hasPlacementFilter ? { enrollments: { some: enrollmentFilter } } : {},
        q.q
          ? {
              OR: [
                { fullName: { contains: q.q, mode: "insensitive" } },
                { fullNameBn: { contains: q.q } },
                { studentNo: { contains: q.q, mode: "insensitive" } },
                ...(term && /^\d{4,}$/.test(term) ? [{ guardians: { some: { guardian: { phone: { contains: term } } } } }] : []),
              ],
            }
          : {},
      ],
    };
    const [field, dir] = q.sort.startsWith("-") ? [q.sort.slice(1), "desc" as const] : [q.sort, "asc" as const];
    const orderBy = field === "name" ? { fullName: dir } : field === "studentNo" ? { studentNo: dir } : { createdAt: dir };

    return this.db.run(async (tx) => {
      const rows = await tx.student.findMany({
        where,
        orderBy: [orderBy, { id: "asc" }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        select: {
          id: true, studentNo: true, fullName: true, fullNameBn: true, gender: true, status: true, dateOfBirth: true, photoFileId: true,
          enrollments: {
            where: q.academicYearId ? { academicYearId: q.academicYearId } : { status: "ACTIVE" },
            take: 1,
            select: {
              rollNo: true, status: true,
              academicYear: { select: { id: true, name: true } },
              class: { select: { id: true, code: true, name: true, nameBn: true } },
              section: { select: { id: true, name: true, nameBn: true, campus: { select: { id: true, code: true, name: true } } } },
            },
          },
          guardians: { where: { isPrimary: true }, take: 1, select: { relationship: true, guardian: { select: { fullName: true, phone: true } } } },
        },
      });
      const total = await tx.student.count({ where });
      const items = rows.map(({ enrollments, guardians, ...s }) => ({
        ...s,
        enrollment: enrollments[0] ?? null,
        primaryGuardian: guardians[0] ? { ...guardians[0].guardian, relationship: guardians[0].relationship } : null,
      }));
      return { items: serialize(items), total, page: q.page, pageSize: q.pageSize };
    });
  }

  // ── Create (FR-025/026/029/031) ─────────────────────────────────────────────
  async create(p: Principal, input: CreateStudentInput) {
    return this.db.run(async (tx) => {
      const tenantId = p.tenant!.tenantId;
      const placement = input.enrollment ? await this.validatePlacement(tx, input.institutionId, input.enrollment) : null;
      assertCan(p, "student.manage", { institutionId: input.institutionId, campusId: placement?.campusId ?? null });
      if (input.photoFileId) await this.files.assertAttachable(tx, input.photoFileId, "STUDENT_PHOTO");

      const admission = toDate(input.admissionDate);
      const studentNo = input.studentNo ?? formatStudentNo(admission.getUTCFullYear(), await nextNumber(tx, `student:${admission.getUTCFullYear()}`));
      const student = await tx.student.create({
        data: {
          tenantId,
          institutionId: input.institutionId,
          studentNo,
          fullName: input.fullName,
          fullNameBn: input.fullNameBn,
          dateOfBirth: toDate(input.dateOfBirth),
          gender: input.gender,
          bloodGroup: input.bloodGroup ?? null,
          religion: input.religion ?? null,
          nationality: input.nationality,
          birthRegNo: input.birthRegNo,
          phone: input.phone ?? null,
          email: input.email ?? null,
          presentAddress: input.presentAddress,
          permanentAddress: input.permanentAddress,
          photoFileId: input.photoFileId ?? null,
          status: input.status,
          admissionDate: admission,
          createdById: p.userId,
        },
      });
      await tx.studentStatusHistory.create({
        data: { tenantId, studentId: student.id, fromStatus: null, toStatus: input.status, reason: "Admitted", effectiveDate: admission, changedById: p.userId },
      });
      if (input.emergencyContacts.length) {
        await tx.emergencyContact.createMany({ data: input.emergencyContacts.map((c, i) => ({ ...c, tenantId, studentId: student.id, sortOrder: i })) });
      }
      const links = input.guardians.some((g) => g.isPrimary) ? input.guardians : input.guardians.map((g, i) => ({ ...g, isPrimary: i === 0 }));
      if (links.filter((g) => g.isPrimary).length > 1) throw new AppException("VALIDATION_FAILED", "Only one guardian can be primary.");
      for (const link of links) await this.linkGuardian(tx, tenantId, student.id, link);

      if (placement && input.enrollment) {
        await tx.enrollment.create({
          data: {
            tenantId,
            studentId: student.id,
            academicYearId: input.enrollment.academicYearId,
            classId: input.enrollment.classId,
            sectionId: input.enrollment.sectionId,
            rollNo: input.enrollment.rollNo ?? null,
            enrolledOn: admission,
            createdById: p.userId,
          },
        });
      }
      await this.audit.inTenant(tx, { tenantId, action: "student.created", targetType: "student", targetId: student.id, metadata: { studentNo, status: input.status } });
      return { id: student.id, studentNo };
    });
  }

  /** Year ∈ institution, class ∈ institution, section ∈ class (also a composite FK), capacity. */
  private async validatePlacement(tx: AppTx, institutionId: string, e: { academicYearId: string; classId: string; sectionId: string }) {
    const [year, klass, section] = [
      await tx.academicYear.findUnique({ where: { id: e.academicYearId } }),
      await tx.schoolClass.findUnique({ where: { id: e.classId } }),
      await tx.section.findUnique({ where: { id: e.sectionId } }),
    ];
    if (!year || !klass || !section) throw new AppException("VALIDATION_FAILED", "Academic year, class or section not found.");
    if (year.institutionId !== institutionId || klass.institutionId !== institutionId) throw new AppException("VALIDATION_FAILED", "Year and class must belong to the student’s institution.");
    if (section.classId !== klass.id) throw new AppException("VALIDATION_FAILED", "The section doesn’t belong to this class.");
    if (!section.isActive || !klass.isActive) throw new AppException("VALIDATION_FAILED", "Only active classes and sections accept new enrollments.");
    if (section.capacity != null) {
      const n = await tx.enrollment.count({ where: { sectionId: section.id, academicYearId: year.id, status: "ACTIVE" } });
      if (n >= section.capacity) throw new AppException("CONFLICT", `Section ${section.name} is full (${section.capacity}).`);
    }
    return { year, klass, section, campusId: section.campusId };
  }

  private async linkGuardian(tx: AppTx, tenantId: string, studentId: string, link: GuardianLink) {
    let guardianId = link.guardianId;
    if (!guardianId) {
      const g = link.guardian!;
      const existing = await tx.guardian.findUnique({ where: { tenantId_phone: { tenantId, phone: g.phone } }, select: { id: true, fullName: true } });
      if (existing) {
        // Phone is the tenant-unique natural key — never silently merge two people.
        throw new AppException("CONFLICT", `A guardian with ${g.phone} already exists (${existing.fullName}). Link the existing guardian instead.`, [
          { path: "guardianId", message: existing.id },
        ]);
      }
      guardianId = (await tx.guardian.create({ data: { ...g, tenantId }, select: { id: true } })).id;
    } else if (!(await tx.guardian.findUnique({ where: { id: guardianId } }))) {
      throw new AppException("VALIDATION_FAILED", "Guardian not found.");
    }
    await tx.studentGuardian.create({
      data: { tenantId, studentId, guardianId, relationship: link.relationship, isPrimary: link.isPrimary, livesWithStudent: link.livesWithStudent },
    });
    return guardianId;
  }

  // ── Profile ─────────────────────────────────────────────────────────────────
  async get(p: Principal, studentId: string) {
    return this.db.run(async (tx) => {
      await loadStudentFor(tx, p, studentId, "student.read");
      const s = await tx.student.findUniqueOrThrow({
        where: { id: studentId },
        include: {
          institution: { select: { id: true, name: true, nameBn: true } },
          emergencyContacts: { orderBy: { sortOrder: "asc" } },
          guardians: {
            orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
            include: {
              guardian: {
                include: {
                  // Siblings: other students linked to the same guardian (FR-030).
                  students: { where: { studentId: { not: studentId }, student: studentScopeWhere(p, "student.read") }, select: { student: { select: { id: true, fullName: true, studentNo: true, status: true } } } },
                },
              },
            },
          },
          enrollments: {
            orderBy: { enrolledOn: "desc" },
            include: {
              academicYear: { select: { id: true, name: true } },
              class: { select: { id: true, code: true, name: true, nameBn: true } },
              section: { select: { id: true, name: true, campus: { select: { id: true, name: true } } } },
            },
          },
          statusHistory: { orderBy: { changedAt: "desc" } },
        },
      });
      const sensitive = can(p, "student.manage", { institutionId: s.institutionId, campusId: s.enrollments.find((e) => e.status === "ACTIVE")?.section.campus.id ?? null });
      const out = redactSensitive(s as unknown as Record<string, unknown>, sensitive) as typeof s;
      out.guardians = s.guardians.map((g) => ({ ...g, guardian: redactSensitive(g.guardian as unknown as Record<string, unknown>, sensitive) as typeof g.guardian }));
      return { ...(serialize(out) as object), canManage: sensitive };
    });
  }

  async update(p: Principal, studentId: string, input: z.infer<typeof updateStudentSchema>) {
    return this.db.run(async (tx) => {
      const s = await loadStudentFor(tx, p, studentId, "student.manage");
      if (s.status === "ARCHIVED") throw new AppException("CONFLICT", "Archived records are read-only.");
      if (input.photoFileId) await this.files.assertAttachable(tx, input.photoFileId, "STUDENT_PHOTO");
      const { emergencyContacts, dateOfBirth, ...rest } = input;
      await tx.student.update({ where: { id: studentId }, data: { ...rest, ...(dateOfBirth ? { dateOfBirth: toDate(dateOfBirth) } : {}) } });
      if (emergencyContacts) {
        await tx.emergencyContact.deleteMany({ where: { studentId } });
        await tx.emergencyContact.createMany({ data: emergencyContacts.map((c, i) => ({ ...c, tenantId: s.tenantId, studentId, sortOrder: i })) });
      }
      await this.audit.inTenant(tx, { tenantId: s.tenantId, action: "student.updated", targetType: "student", targetId: studentId, metadata: { fields: Object.keys(input) } });
      return { id: studentId };
    });
  }

  // ── Lifecycle (FR-028) ──────────────────────────────────────────────────────
  async changeStatus(p: Principal, studentId: string, input: z.infer<typeof studentStatusChangeSchema>) {
    return this.db.run(async (tx) => {
      const s = await loadStudentFor(tx, p, studentId, "student.manage");
      if (!STUDENT_TRANSITIONS[s.status].includes(input.status)) {
        throw new AppException("CONFLICT", `A ${s.status.toLowerCase()} student can’t become ${input.status.toLowerCase()}.`);
      }
      const effective = toDate(input.effectiveDate);
      if (s.status === "ACTIVE") {
        const closed = await tx.enrollment.updateMany({
          where: { studentId, status: "ACTIVE" },
          data: { status: CLOSE_AS[input.status] ?? "WITHDRAWN", endedOn: effective },
        });
        if (closed.count === 0 && input.status !== "ARCHIVED") {
          // Data repaired outside the app; still allowed, but recorded.
        }
      }
      if (input.status === "ACTIVE") {
        if (!input.enrollment) throw new AppException("VALIDATION_FAILED", "Choose a class and section to (re)activate the student.", [{ path: "enrollment", message: "Required" }]);
        await this.validatePlacement(tx, s.institutionId, input.enrollment);
        const existing = await tx.enrollment.findUnique({ where: { tenantId_studentId_academicYearId: { tenantId: s.tenantId, studentId, academicYearId: input.enrollment.academicYearId } } });
        if (existing) throw new AppException("CONFLICT", "The student already has an enrollment record for that academic year. Choose the next year.");
        const prev = await tx.enrollment.findFirst({ where: { studentId }, orderBy: { enrolledOn: "desc" }, select: { id: true } });
        await tx.enrollment.create({
          data: { tenantId: s.tenantId, studentId, ...input.enrollment, rollNo: input.enrollment.rollNo ?? null, enrolledOn: effective, previousEnrollmentId: prev?.id, createdById: p.userId },
        });
      }
      await tx.student.update({ where: { id: studentId }, data: { status: input.status } });
      await tx.studentStatusHistory.create({
        data: { tenantId: s.tenantId, studentId, fromStatus: s.status, toStatus: input.status, reason: input.reason, effectiveDate: effective, changedById: p.userId },
      });
      await this.audit.inTenant(tx, { tenantId: s.tenantId, action: "student.status_changed", targetType: "student", targetId: studentId, metadata: { from: s.status, to: input.status, reason: input.reason } });
      return { id: studentId, status: input.status };
    });
  }

  // ── Guardians (FR-029/030) ──────────────────────────────────────────────────
  async addGuardian(p: Principal, studentId: string, link: GuardianLink) {
    return this.db.run(async (tx) => {
      const s = await loadStudentFor(tx, p, studentId, "student.manage");
      if (link.isPrimary) await tx.studentGuardian.updateMany({ where: { studentId, isPrimary: true }, data: { isPrimary: false } });
      const guardianId = await this.linkGuardian(tx, s.tenantId, studentId, link);
      await this.audit.inTenant(tx, { tenantId: s.tenantId, action: "student.guardian_linked", targetType: "student", targetId: studentId, metadata: { guardianId, relationship: link.relationship } });
      return { studentId, guardianId };
    });
  }

  async removeGuardian(p: Principal, studentId: string, guardianId: string) {
    return this.db.run(async (tx) => {
      const s = await loadStudentFor(tx, p, studentId, "student.manage");
      const links = await tx.studentGuardian.findMany({ where: { studentId } });
      const target = links.find((l) => l.guardianId === guardianId);
      if (!target) throw new AppException("NOT_FOUND", "Guardian isn’t linked to this student.");
      if (links.length === 1) throw new AppException("CONFLICT", "A student must keep at least one guardian.");
      await tx.studentGuardian.delete({ where: { id: target.id } });
      if (target.isPrimary) {
        const next = links.find((l) => l.id !== target.id)!;
        await tx.studentGuardian.update({ where: { id: next.id }, data: { isPrimary: true } });
      }
      await this.audit.inTenant(tx, { tenantId: s.tenantId, action: "student.guardian_unlinked", targetType: "student", targetId: studentId, metadata: { guardianId } });
    });
  }

  async setPrimaryGuardian(p: Principal, studentId: string, guardianId: string) {
    return this.db.run(async (tx) => {
      const s = await loadStudentFor(tx, p, studentId, "student.manage");
      const link = await tx.studentGuardian.findFirst({ where: { studentId, guardianId } });
      if (!link) throw new AppException("NOT_FOUND", "Guardian isn’t linked to this student.");
      await tx.studentGuardian.updateMany({ where: { studentId, isPrimary: true }, data: { isPrimary: false } });
      await tx.studentGuardian.update({ where: { id: link.id }, data: { isPrimary: true } });
      await this.audit.inTenant(tx, { tenantId: s.tenantId, action: "student.primary_guardian_set", targetType: "student", targetId: studentId, metadata: { guardianId } });
    });
  }

  async lookupGuardian(p: Principal, phone: string) {
    return this.db.run(async (tx) => {
      const g = await tx.guardian.findUnique({
        where: { tenantId_phone: { tenantId: p.tenant!.tenantId, phone } },
        select: {
          id: true, fullName: true, fullNameBn: true, phone: true, email: true, occupation: true,
          students: { select: { relationship: true, student: { select: { id: true, fullName: true, studentNo: true, institutionId: true } } } },
        },
      });
      if (!g) return null;
      // Only reveal children the caller may see.
      const visible = g.students.filter((l) => can(p, "student.read", { institutionId: l.student.institutionId }));
      return { ...g, students: visible };
    });
  }

  // ── Promotion (FR-043, BR-004) ──────────────────────────────────────────────
  async promote(p: Principal, input: z.infer<typeof promoteSchema>) {
    return this.db.run(async (tx) => {
      const [from, to] = [
        await tx.academicYear.findUnique({ where: { id: input.fromAcademicYearId } }),
        await tx.academicYear.findUnique({ where: { id: input.toAcademicYearId } }),
      ];
      if (!from || !to) throw new AppException("NOT_FOUND", "Academic year not found.");
      if (from.institutionId !== to.institutionId) throw new AppException("VALIDATION_FAILED", "Both years must belong to the same institution.");
      if (to.startDate <= from.startDate) throw new AppException("VALIDATION_FAILED", "Promote into a later academic year.");
      assertCan(p, "student.manage", { institutionId: from.institutionId });

      const results: { studentId: string; enrollmentId: string }[] = [];
      for (const [i, item] of input.items.entries()) {
        const current = await tx.enrollment.findFirst({ where: { studentId: item.studentId, academicYearId: from.id, status: "ACTIVE" } });
        if (!current) throw new AppException("VALIDATION_FAILED", `Item ${i + 1}: the student has no active enrollment in ${from.name}.`, [{ path: `items.${i}.studentId`, message: "No active enrollment" }]);
        if (item.outcome === "REPEATED" && item.toClassId !== current.classId) {
          throw new AppException("VALIDATION_FAILED", `Item ${i + 1}: a repeating student stays in the same class.`, [{ path: `items.${i}.toClassId`, message: "Must equal current class" }]);
        }
        await this.validatePlacement(tx, from.institutionId, { academicYearId: to.id, classId: item.toClassId, sectionId: item.toSectionId });
        // Close the old record (allowed exactly once: closed enrollments are frozen by trigger)…
        await tx.enrollment.update({ where: { id: current.id }, data: { status: item.outcome, endedOn: from.endDate < to.startDate ? from.endDate : to.startDate } });
        // …and open a new one. History is never rewritten.
        const next = await tx.enrollment.create({
          data: {
            tenantId: current.tenantId,
            studentId: item.studentId,
            academicYearId: to.id,
            classId: item.toClassId,
            sectionId: item.toSectionId,
            rollNo: item.rollNo ?? null,
            enrolledOn: to.startDate,
            previousEnrollmentId: current.id,
            createdById: p.userId,
          },
        });
        results.push({ studentId: item.studentId, enrollmentId: next.id });
      }
      await this.audit.inTenant(tx, {
        tenantId: p.tenant!.tenantId,
        action: "students.promoted",
        targetType: "academic_year",
        targetId: to.id,
        metadata: { from: from.name, to: to.name, count: results.length },
      });
      return { promoted: results.length, results };
    });
  }
}
