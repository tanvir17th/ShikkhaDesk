import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import {
  EMPLOYMENT_STATUS,
  employeeSchema,
  employeeUpdateSchema,
  endAssignmentSchema,
  teacherAssignmentSchema,
} from "@shikkhadesk/shared";
import { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import { CurrentPrincipal, RequirePermissions } from "../authz/decorators.js";
import type { Principal } from "../authz/principal.js";
import { assertCan, institutionCampusFilter } from "../authz/scope.js";
import { AppException } from "../common/app-exception.js";
import { formatEmployeeNo, nextNumber } from "../common/counters.js";
import { toDate, todayIso } from "../common/dates.js";
import { serialize } from "../common/serialize.js";
import type { AppTx } from "../database/prisma.factory.js";
import { TenantDb } from "../database/tenant-db.service.js";
import type { Prisma } from "../generated/prisma/client.js";

const id = z.uuid();
const staffQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(100).optional(),
  campusId: z.uuid().optional(),
  departmentId: z.uuid().optional(),
  status: z.enum(EMPLOYMENT_STATUS).optional(),
  teachersOnly: z.stringbool().optional(),
});

/** FR-038 – FR-040. */
@ApiTags("staff")
@ApiBearerAuth()
@Controller({ path: "tenant", version: "1" })
export class StaffController {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
  ) {}

  /** Campus-scoped staff readers see only their campus; institution-scoped see their institution. */
  private scopeWhere(p: Principal, permission: "staff.read" | "staff.manage"): Prisma.EmployeeWhereInput {
    const scope = institutionCampusFilter(p, permission);
    if (!scope) return {};
    return { OR: [{ campusId: { in: scope.campusIds } }, { campus: { institutionId: { in: scope.institutionIds } } }] };
  }

  private async loadEmployee(tx: AppTx, p: Principal, employeeId: string, permission: "staff.read" | "staff.manage") {
    const e = await tx.employee.findUnique({ where: { id: employeeId }, include: { campus: { select: { institutionId: true } } } });
    if (!e) throw new AppException("NOT_FOUND", "Staff member not found.");
    assertCan(p, permission, { institutionId: e.campus.institutionId, campusId: e.campusId });
    return e;
  }

  @Get("staff")
  @RequirePermissions("staff.read")
  async list(@CurrentPrincipal() p: Principal, @Query({ schema: staffQuery }) q: z.infer<typeof staffQuery>) {
    const where: Prisma.EmployeeWhereInput = {
      AND: [
        this.scopeWhere(p, "staff.read"),
        q.q
          ? { OR: [{ fullName: { contains: q.q, mode: "insensitive" } }, { fullNameBn: { contains: q.q } }, { employeeNo: { contains: q.q, mode: "insensitive" } }, { phone: { contains: q.q } }] }
          : {},
        q.campusId ? { campusId: q.campusId } : {},
        q.departmentId ? { departmentId: q.departmentId } : {},
        q.status ? { status: q.status } : {},
        q.teachersOnly ? { teacher: { isNot: null } } : {},
      ],
    };
    return this.db.run(async (tx) => {
      const items = await tx.employee.findMany({
        where,
        orderBy: { fullName: "asc" },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: {
          campus: { select: { id: true, code: true, name: true } },
          department: { select: { id: true, name: true } },
          teacher: { select: { id: true, specialization: true, _count: { select: { assignments: { where: { effectiveTo: null } } } } } },
        },
      });
      const total = await tx.employee.count({ where });
      return { items: serialize(items), total, page: q.page, pageSize: q.pageSize };
    });
  }

  @Post("staff")
  @RequirePermissions("staff.manage")
  async create(@CurrentPrincipal() p: Principal, @Body({ schema: employeeSchema }) body: z.infer<typeof employeeSchema>) {
    return this.db.run(async (tx) => {
      const campus = await tx.campus.findUnique({ where: { id: body.campusId } });
      if (!campus) throw new AppException("VALIDATION_FAILED", "Campus not found.");
      assertCan(p, "staff.manage", { institutionId: campus.institutionId, campusId: campus.id });
      if (body.departmentId) {
        const d = await tx.department.findUnique({ where: { id: body.departmentId } });
        if (!d || d.institutionId !== campus.institutionId) throw new AppException("VALIDATION_FAILED", "Department belongs to a different institution.");
      }
      const tenantId = p.tenant!.tenantId;
      const employeeNo = body.employeeNo ?? formatEmployeeNo(await nextNumber(tx, "employee"));
      const { isTeacher, qualification, specialization, employeeNo: _ignored, joinDate, ...rest } = body;
      const e = await tx.employee.create({ data: { ...rest, tenantId, employeeNo, joinDate: toDate(joinDate) } });
      if (isTeacher) await tx.teacherProfile.create({ data: { tenantId, employeeId: e.id, qualification, specialization } });
      await this.audit.inTenant(tx, { tenantId, action: "staff.created", targetType: "employee", targetId: e.id, metadata: { employeeNo, isTeacher } });
      return serialize({ ...e, isTeacher });
    });
  }

  @Get("staff/:employeeId")
  @RequirePermissions("staff.read")
  async get(@CurrentPrincipal() p: Principal, @Param("employeeId", { schema: id }) employeeId: string) {
    return this.db.run(async (tx) => {
      await this.loadEmployee(tx, p, employeeId, "staff.read");
      const e = await tx.employee.findUniqueOrThrow({
        where: { id: employeeId },
        include: {
          campus: { select: { id: true, code: true, name: true } },
          department: { select: { id: true, name: true } },
          teacher: {
            include: {
              assignments: {
                orderBy: [{ effectiveTo: { sort: "desc", nulls: "first" } }, { effectiveFrom: "desc" }],
                include: {
                  academicYear: { select: { id: true, name: true } },
                  section: { select: { id: true, name: true, class: { select: { id: true, code: true, name: true } } } },
                  subject: { select: { id: true, code: true, name: true } },
                },
              },
            },
          },
        },
      });
      return serialize(e);
    });
  }

  @Patch("staff/:employeeId")
  @RequirePermissions("staff.manage")
  async update(@CurrentPrincipal() p: Principal, @Param("employeeId", { schema: id }) employeeId: string, @Body({ schema: employeeUpdateSchema }) body: z.infer<typeof employeeUpdateSchema>) {
    return this.db.run(async (tx) => {
      const e = await this.loadEmployee(tx, p, employeeId, "staff.manage");
      const { isTeacher, qualification, specialization, joinDate, ...rest } = body;
      let institutionId = e.campus.institutionId;
      const moving = !!rest.campusId && rest.campusId !== e.campusId;
      if (moving) {
        const target = await tx.campus.findUnique({ where: { id: rest.campusId } });
        if (!target) throw new AppException("VALIDATION_FAILED", "Campus not found.");
        assertCan(p, "staff.manage", { institutionId: target.institutionId, campusId: target.id });
        if (target.institutionId !== institutionId && (await tx.teacherAssignment.count({ where: { teacher: { employeeId }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: toDate(todayIso()) } }] } }))) {
          throw new AppException("CONFLICT", "End this teacher’s current assignments before moving them to another institution.");
        }
        institutionId = target.institutionId;
      }
      const departmentId = rest.departmentId === undefined ? e.departmentId : rest.departmentId;
      if (departmentId && (rest.departmentId !== undefined || moving)) {
        const d = await tx.department.findUnique({ where: { id: departmentId } });
        if (!d || d.institutionId !== institutionId) throw new AppException("VALIDATION_FAILED", "Department belongs to a different institution.", [{ path: "departmentId", message: "Choose a department of this institution" }]);
      }
      const updated = await tx.employee.update({ where: { id: employeeId }, data: { ...rest, ...(joinDate ? { joinDate: toDate(joinDate) } : {}) } });
      const profile = await tx.teacherProfile.findUnique({ where: { tenantId_employeeId: { tenantId: e.tenantId, employeeId } } });
      if (isTeacher === true || qualification !== undefined || specialization !== undefined) {
        if (profile) await tx.teacherProfile.update({ where: { id: profile.id }, data: { isActive: isTeacher ?? profile.isActive, qualification, specialization } });
        else if (isTeacher) await tx.teacherProfile.create({ data: { tenantId: e.tenantId, employeeId, qualification, specialization } });
      } else if (isTeacher === false && profile) {
        await tx.teacherProfile.update({ where: { id: profile.id }, data: { isActive: false } });
      }
      // The TEACHER grant follows the campus; broader roles are changed deliberately by an admin.
      if (moving && e.userId) {
        await tx.membershipRole.updateMany({ where: { membership: { userId: e.userId }, role: { key: "TEACHER" }, scopeType: "CAMPUS", campusId: e.campusId }, data: { campusId: rest.campusId, institutionId } });
      }
      await this.audit.inTenant(tx, { tenantId: e.tenantId, action: "staff.updated", targetType: "employee", targetId: employeeId, metadata: { fields: Object.keys(body), ...(moving ? { campus: { from: e.campusId, to: rest.campusId } } : {}) } });
      return serialize(updated);
    });
  }

  // ── Teaching assignments (FR-040) ───────────────────────────────────────────
  @Post("teacher-assignments")
  @RequirePermissions("staff.manage")
  async assign(@CurrentPrincipal() p: Principal, @Body({ schema: teacherAssignmentSchema }) body: z.infer<typeof teacherAssignmentSchema>) {
    return this.db.run(async (tx) => {
      const teacher = await tx.teacherProfile.findUnique({ where: { id: body.teacherId }, include: { employee: { include: { campus: true } } } });
      if (!teacher || !teacher.isActive || teacher.employee.status !== "ACTIVE") throw new AppException("VALIDATION_FAILED", "Choose an active teacher.");
      const section = await tx.section.findUnique({ where: { id: body.sectionId }, include: { class: true } });
      const year = await tx.academicYear.findUnique({ where: { id: body.academicYearId } });
      if (!section || !year) throw new AppException("NOT_FOUND", "Section or academic year not found.");
      if (year.institutionId !== section.class.institutionId) throw new AppException("VALIDATION_FAILED", "The academic year belongs to a different institution.");
      // FR-039: a teacher cannot be assigned outside the institution they work in.
      if (teacher.employee.campus.institutionId !== section.class.institutionId) throw new AppException("VALIDATION_FAILED", "This teacher works at a different institution.");
      assertCan(p, "staff.manage", { institutionId: section.class.institutionId, campusId: section.campusId });

      const from = toDate(body.effectiveFrom);
      const to = body.effectiveTo ? toDate(body.effectiveTo) : null;
      if (from < year.startDate || (to ?? year.endDate) > year.endDate) throw new AppException("VALIDATION_FAILED", "Assignment dates must fall within the academic year.");
      if (body.subjectId) {
        const mapped = await tx.classSubject.findFirst({ where: { classId: section.classId, subjectId: body.subjectId } });
        if (!mapped) throw new AppException("VALIDATION_FAILED", "This subject isn’t taught in the section’s class.");
      }
      // Overlaps are rejected by the database exclusion constraints (mapped to a clear 409).
      const a = await tx.teacherAssignment.create({
        data: {
          tenantId: p.tenant!.tenantId,
          teacherId: body.teacherId,
          academicYearId: body.academicYearId,
          sectionId: body.sectionId,
          subjectId: body.subjectId ?? null,
          role: body.role,
          effectiveFrom: from,
          effectiveTo: to,
          createdById: p.userId,
        },
      });
      await this.audit.inTenant(tx, { tenantId: a.tenantId, action: "teacher_assignment.created", targetType: "teacher_assignment", targetId: a.id, metadata: { role: a.role } });
      return serialize(a);
    });
  }

  @Post("teacher-assignments/:assignmentId/end")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions("staff.manage")
  async end(@CurrentPrincipal() p: Principal, @Param("assignmentId", { schema: id }) assignmentId: string, @Body({ schema: endAssignmentSchema }) body: z.infer<typeof endAssignmentSchema>) {
    return this.db.run(async (tx) => {
      const a = await tx.teacherAssignment.findUnique({ where: { id: assignmentId }, include: { section: { include: { class: true } } } });
      if (!a) throw new AppException("NOT_FOUND", "Assignment not found.");
      assertCan(p, "staff.manage", { institutionId: a.section.class.institutionId, campusId: a.section.campusId });
      const to = toDate(body.effectiveTo);
      if (to < a.effectiveFrom) throw new AppException("VALIDATION_FAILED", "End date is before the start date.");
      if (a.effectiveTo && a.effectiveTo <= to) throw new AppException("CONFLICT", "This assignment already ends earlier.");
      const updated = await tx.teacherAssignment.update({ where: { id: assignmentId }, data: { effectiveTo: to } });
      await this.audit.inTenant(tx, { tenantId: a.tenantId, action: "teacher_assignment.ended", targetType: "teacher_assignment", targetId: a.id, metadata: { effectiveTo: body.effectiveTo } });
      return serialize(updated);
    });
  }

  @Get("sections/:sectionId/teachers")
  @RequirePermissions("staff.read")
  async sectionTeachers(@CurrentPrincipal() p: Principal, @Param("sectionId", { schema: id }) sectionId: string) {
    return this.db.run(async (tx) => {
      const s = await tx.section.findUnique({ where: { id: sectionId }, include: { class: true } });
      if (!s) throw new AppException("NOT_FOUND", "Section not found.");
      assertCan(p, "staff.read", { institutionId: s.class.institutionId, campusId: s.campusId });
      const rows = await tx.teacherAssignment.findMany({
        where: { sectionId, effectiveTo: null },
        include: { teacher: { include: { employee: { select: { id: true, fullName: true, employeeNo: true } } } }, subject: { select: { code: true, name: true } } },
        orderBy: { role: "asc" },
      });
      return serialize(rows);
    });
  }
}
