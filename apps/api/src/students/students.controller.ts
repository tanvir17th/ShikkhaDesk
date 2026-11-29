import { Body, Controller, Delete, Get, Header, HttpCode, HttpStatus, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import {
  bdMobileSchema,
  createStudentSchema,
  guardianLinkSchema,
  guardianUpdateSchema,
  importPreviewSchema,
  promoteSchema,
  studentListQuerySchema,
  studentStatusChangeSchema,
  updateStudentSchema,
  type CreateStudentInput,
  type StudentListQuery,
} from "@shikkhadesk/shared";
import { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import { can } from "../authz/access-policy.js";
import { CurrentPrincipal, RequirePermissions } from "../authz/decorators.js";
import type { Principal } from "../authz/principal.js";
import { AppException } from "../common/app-exception.js";
import { serialize } from "../common/serialize.js";
import { TenantDb } from "../database/tenant-db.service.js";
import { StudentImportService } from "./student-import.service.js";
import { StudentsService } from "./students.service.js";

const id = z.uuid();

/** FR-025 – FR-033, FR-043. */
@ApiTags("students")
@ApiBearerAuth()
@Controller({ path: "tenant", version: "1" })
export class StudentsController {
  constructor(
    private readonly students: StudentsService,
    private readonly imports: StudentImportService,
    private readonly db: TenantDb,
    private readonly audit: AuditService,
  ) {}

  @Get("students")
  @RequirePermissions("student.read")
  list(@CurrentPrincipal() p: Principal, @Query({ schema: studentListQuerySchema }) q: StudentListQuery) {
    return this.students.list(p, q);
  }

  @Post("students")
  @RequirePermissions("student.manage")
  create(@CurrentPrincipal() p: Principal, @Body({ schema: createStudentSchema }) body: CreateStudentInput) {
    return this.students.create(p, body);
  }

  // Static routes before :studentId.
  @Get("students/import/template")
  @RequirePermissions("student.manage")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="shikkhadesk-students-template.csv"')
  template() {
    return this.imports.template();
  }

  @Post("students/import/preview")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions("student.manage")
  preview(@CurrentPrincipal() p: Principal, @Body({ schema: importPreviewSchema }) body: z.infer<typeof importPreviewSchema>) {
    return this.imports.preview(p, body);
  }

  @Post("students/import/:jobId/commit")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions("student.manage")
  commit(@CurrentPrincipal() p: Principal, @Param("jobId", { schema: id }) jobId: string) {
    return this.imports.commit(p, jobId);
  }

  @Post("students/promote")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions("student.manage")
  promote(@CurrentPrincipal() p: Principal, @Body({ schema: promoteSchema }) body: z.infer<typeof promoteSchema>) {
    return this.students.promote(p, body);
  }

  @Get("students/:studentId")
  @RequirePermissions("student.read")
  get(@CurrentPrincipal() p: Principal, @Param("studentId", { schema: id }) studentId: string) {
    return this.students.get(p, studentId);
  }

  @Patch("students/:studentId")
  @RequirePermissions("student.manage")
  update(@CurrentPrincipal() p: Principal, @Param("studentId", { schema: id }) studentId: string, @Body({ schema: updateStudentSchema }) body: z.infer<typeof updateStudentSchema>) {
    return this.students.update(p, studentId, body);
  }

  @Post("students/:studentId/status")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions("student.manage")
  status(@CurrentPrincipal() p: Principal, @Param("studentId", { schema: id }) studentId: string, @Body({ schema: studentStatusChangeSchema }) body: z.infer<typeof studentStatusChangeSchema>) {
    return this.students.changeStatus(p, studentId, body);
  }

  @Post("students/:studentId/guardians")
  @RequirePermissions("student.manage")
  addGuardian(@CurrentPrincipal() p: Principal, @Param("studentId", { schema: id }) studentId: string, @Body({ schema: guardianLinkSchema }) body: z.infer<typeof guardianLinkSchema>) {
    return this.students.addGuardian(p, studentId, body);
  }

  @Delete("students/:studentId/guardians/:guardianId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions("student.manage")
  async removeGuardian(@CurrentPrincipal() p: Principal, @Param("studentId", { schema: id }) studentId: string, @Param("guardianId", { schema: id }) guardianId: string) {
    await this.students.removeGuardian(p, studentId, guardianId);
  }

  @Post("students/:studentId/guardians/:guardianId/primary")
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions("student.manage")
  async primary(@CurrentPrincipal() p: Principal, @Param("studentId", { schema: id }) studentId: string, @Param("guardianId", { schema: id }) guardianId: string) {
    await this.students.setPrimaryGuardian(p, studentId, guardianId);
  }

  /** Duplicate detection before creating a guardian (sibling linking). */
  @Get("guardians/lookup")
  @RequirePermissions("student.manage")
  lookup(@CurrentPrincipal() p: Principal, @Query({ schema: z.object({ phone: bdMobileSchema }) }) q: { phone: string }) {
    return this.students.lookupGuardian(p, q.phone);
  }

  @Patch("guardians/:guardianId")
  @RequirePermissions("student.manage")
  async updateGuardian(@CurrentPrincipal() p: Principal, @Param("guardianId", { schema: id }) guardianId: string, @Body({ schema: guardianUpdateSchema }) body: z.infer<typeof guardianUpdateSchema>) {
    return this.db.run(async (tx) => {
      const g = await tx.guardian.findUnique({ where: { id: guardianId }, include: { students: { select: { student: { select: { institutionId: true } } } } } });
      if (!g) throw new AppException("NOT_FOUND", "Guardian not found.");
      // Must be able to manage every child this guardian is linked to.
      if (!g.students.every((l) => can(p, "student.manage", { institutionId: l.student.institutionId }))) throw new AppException("FORBIDDEN", "You can’t edit this guardian.");
      const updated = await tx.guardian.update({ where: { id: guardianId }, data: body });
      await this.audit.inTenant(tx, { tenantId: g.tenantId, action: "guardian.updated", targetType: "guardian", targetId: guardianId, metadata: { fields: Object.keys(body) } });
      return serialize(updated);
    });
  }
}
