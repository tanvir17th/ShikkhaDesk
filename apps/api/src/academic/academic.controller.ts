import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import {
  academicYearSchema,
  bandRanges,
  classSchema,
  classSubjectsSchema,
  classUpdateSchema,
  gradingScaleSchema,
  gradingVersionSchema,
  sectionSchema,
  sectionUpdateSchema,
  subjectSchema,
  subjectUpdateSchema,
  termSchema,
} from "@shikkhadesk/shared";
import { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import { CurrentPrincipal, RequirePermissions } from "../authz/decorators.js";
import { visibleInstitutionIds } from "../authz/institution-scope.js";
import type { Principal } from "../authz/principal.js";
import { assertCan } from "../authz/scope.js";
import { AppException } from "../common/app-exception.js";
import { toDate } from "../common/dates.js";
import { serialize } from "../common/serialize.js";
import type { AppTx } from "../database/prisma.factory.js";
import { TenantDb } from "../database/tenant-db.service.js";

const id = z.uuid();
const byInstitution = z.object({ institutionId: z.uuid().optional() });
const yearUpdate = z
  .object({ name: z.string().trim().min(1).max(40), startDate: z.iso.date(), endDate: z.iso.date() })
  .partial()
  .refine((v) => !v.startDate || !v.endDate || v.endDate > v.startDate, { path: ["endDate"], message: "End date must be after the start date" });
const termUpdate = z
  .object({ name: z.string().trim().min(1).max(60), nameBn: z.string().trim().max(60).nullable(), sequence: z.number().int().min(1).max(12), startDate: z.iso.date(), endDate: z.iso.date() })
  .partial();

/**
 * FR-020 – FR-024, FR-042. Reads need academic.read, writes academic.manage, always
 * re-checked against the institution the record belongs to (scoped ABAC).
 */
@ApiTags("academic")
@ApiBearerAuth()
@Controller({ path: "tenant", version: "1" })
export class AcademicController {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
  ) {}

  private async institutionFilter(tx: AppTx, p: Principal, institutionId?: string) {
    const visible = await visibleInstitutionIds(tx, p, "academic.read");
    if (!visible) return institutionId ? { institutionId } : {};
    return { institutionId: { in: institutionId ? visible.filter((v) => v === institutionId) : visible } };
  }

  private log(tx: AppTx, p: Principal, action: string, targetType: string, targetId: string, metadata?: Record<string, unknown>) {
    return this.audit.inTenant(tx, { tenantId: p.tenant!.tenantId, action, targetType, targetId, metadata: metadata as never });
  }

  // ── Academic years (FR-020) ─────────────────────────────────────────────────
  @Get("academic-years")
  @RequirePermissions("academic.read")
  async years(@CurrentPrincipal() p: Principal, @Query({ schema: byInstitution }) q: z.infer<typeof byInstitution>) {
    return this.db.run(async (tx) =>
      serialize(
        await tx.academicYear.findMany({
          where: await this.institutionFilter(tx, p, q.institutionId),
          orderBy: { startDate: "desc" },
          include: { terms: { orderBy: { sequence: "asc" } }, _count: { select: { enrollments: true } } },
        }),
      ),
    );
  }

  @Post("academic-years")
  @RequirePermissions("academic.manage")
  async createYear(@CurrentPrincipal() p: Principal, @Body({ schema: academicYearSchema }) body: z.infer<typeof academicYearSchema>) {
    assertCan(p, "academic.manage", { institutionId: body.institutionId });
    return this.db.run(async (tx) => {
      if (body.isCurrent) await tx.academicYear.updateMany({ where: { institutionId: body.institutionId, isCurrent: true }, data: { isCurrent: false } });
      const y = await tx.academicYear.create({
        data: { tenantId: p.tenant!.tenantId, institutionId: body.institutionId, name: body.name, startDate: toDate(body.startDate), endDate: toDate(body.endDate), isCurrent: body.isCurrent },
      });
      await this.log(tx, p, "academic_year.created", "academic_year", y.id, { name: y.name });
      return serialize(y);
    });
  }

  @Patch("academic-years/:yearId")
  @RequirePermissions("academic.manage")
  async updateYear(@CurrentPrincipal() p: Principal, @Param("yearId", { schema: id }) yearId: string, @Body({ schema: yearUpdate }) body: z.infer<typeof yearUpdate>) {
    return this.db.run(async (tx) => {
      const y = await tx.academicYear.findUnique({ where: { id: yearId } });
      if (!y) throw new AppException("NOT_FOUND", "Academic year not found.");
      assertCan(p, "academic.manage", { institutionId: y.institutionId });
      const start = body.startDate ? toDate(body.startDate) : y.startDate;
      const end = body.endDate ? toDate(body.endDate) : y.endDate;
      if (end <= start) throw new AppException("VALIDATION_FAILED", "End date must be after the start date.");
      const outside = await tx.term.count({ where: { academicYearId: yearId, OR: [{ startDate: { lt: start } }, { endDate: { gt: end } }] } });
      if (outside) throw new AppException("VALIDATION_FAILED", "Some terms would fall outside the new dates. Adjust the terms first.");
      const updated = await tx.academicYear.update({ where: { id: yearId }, data: { name: body.name, startDate: start, endDate: end } });
      await this.log(tx, p, "academic_year.updated", "academic_year", yearId, { fields: Object.keys(body) });
      return serialize(updated);
    });
  }

  @Post("academic-years/:yearId/make-current")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions("academic.manage")
  async makeCurrent(@CurrentPrincipal() p: Principal, @Param("yearId", { schema: id }) yearId: string) {
    return this.db.run(async (tx) => {
      const y = await tx.academicYear.findUnique({ where: { id: yearId } });
      if (!y) throw new AppException("NOT_FOUND", "Academic year not found.");
      assertCan(p, "academic.manage", { institutionId: y.institutionId });
      await tx.academicYear.updateMany({ where: { institutionId: y.institutionId, isCurrent: true }, data: { isCurrent: false } });
      await tx.academicYear.update({ where: { id: yearId }, data: { isCurrent: true } });
      await this.log(tx, p, "academic_year.made_current", "academic_year", yearId);
      return { id: yearId, isCurrent: true };
    });
  }

  @Post("terms")
  @RequirePermissions("academic.manage")
  async createTerm(@CurrentPrincipal() p: Principal, @Body({ schema: termSchema }) body: z.infer<typeof termSchema>) {
    return this.db.run(async (tx) => {
      const y = await tx.academicYear.findUnique({ where: { id: body.academicYearId } });
      if (!y) throw new AppException("NOT_FOUND", "Academic year not found.");
      assertCan(p, "academic.manage", { institutionId: y.institutionId });
      const t = await tx.term.create({
        data: { tenantId: p.tenant!.tenantId, academicYearId: y.id, name: body.name, nameBn: body.nameBn, sequence: body.sequence, startDate: toDate(body.startDate), endDate: toDate(body.endDate) },
      });
      await this.log(tx, p, "term.created", "term", t.id);
      return serialize(t);
    });
  }

  @Patch("terms/:termId")
  @RequirePermissions("academic.manage")
  async updateTerm(@CurrentPrincipal() p: Principal, @Param("termId", { schema: id }) termId: string, @Body({ schema: termUpdate }) body: z.infer<typeof termUpdate>) {
    return this.db.run(async (tx) => {
      const t = await tx.term.findUnique({ where: { id: termId }, include: { academicYear: { select: { institutionId: true } } } });
      if (!t) throw new AppException("NOT_FOUND", "Term not found.");
      assertCan(p, "academic.manage", { institutionId: t.academicYear.institutionId });
      const updated = await tx.term.update({
        where: { id: termId },
        data: { ...body, startDate: body.startDate ? toDate(body.startDate) : undefined, endDate: body.endDate ? toDate(body.endDate) : undefined },
      });
      if (updated.endDate <= updated.startDate) throw new AppException("VALIDATION_FAILED", "End date must be after the start date.");
      await this.log(tx, p, "term.updated", "term", termId);
      return serialize(updated);
    });
  }

  @Delete("terms/:termId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions("academic.manage")
  async deleteTerm(@CurrentPrincipal() p: Principal, @Param("termId", { schema: id }) termId: string) {
    await this.db.run(async (tx) => {
      const t = await tx.term.findUnique({ where: { id: termId }, include: { academicYear: { select: { institutionId: true } } } });
      if (!t) throw new AppException("NOT_FOUND", "Term not found.");
      assertCan(p, "academic.manage", { institutionId: t.academicYear.institutionId });
      await tx.term.delete({ where: { id: termId } });
      await this.log(tx, p, "term.deleted", "term", termId, { name: t.name });
    });
  }

  // ── Classes & sections (FR-021/024, FR-042) ─────────────────────────────────
  @Get("classes")
  @RequirePermissions("academic.read")
  async classes(@CurrentPrincipal() p: Principal, @Query({ schema: byInstitution }) q: z.infer<typeof byInstitution>) {
    return this.db.run(async (tx) =>
      serialize(
        await tx.schoolClass.findMany({
          where: await this.institutionFilter(tx, p, q.institutionId),
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          include: {
            sections: { orderBy: { name: "asc" }, include: { campus: { select: { id: true, code: true, name: true } } } },
            subjects: { orderBy: { sortOrder: "asc" }, include: { subject: { select: { id: true, code: true, name: true, nameBn: true, type: true } } } },
          },
        }),
      ),
    );
  }

  @Post("classes")
  @RequirePermissions("academic.manage")
  async createClass(@CurrentPrincipal() p: Principal, @Body({ schema: classSchema }) body: z.infer<typeof classSchema>) {
    assertCan(p, "academic.manage", { institutionId: body.institutionId });
    return this.db.run(async (tx) => {
      const c = await tx.schoolClass.create({ data: { ...body, tenantId: p.tenant!.tenantId } });
      await this.log(tx, p, "class.created", "class", c.id, { code: c.code });
      return serialize(c);
    });
  }

  @Patch("classes/:classId")
  @RequirePermissions("academic.manage")
  async updateClass(@CurrentPrincipal() p: Principal, @Param("classId", { schema: id }) classId: string, @Body({ schema: classUpdateSchema }) body: z.infer<typeof classUpdateSchema>) {
    return this.db.run(async (tx) => {
      const c = await tx.schoolClass.findUnique({ where: { id: classId } });
      if (!c) throw new AppException("NOT_FOUND", "Class not found.");
      assertCan(p, "academic.manage", { institutionId: c.institutionId });
      const updated = await tx.schoolClass.update({ where: { id: classId }, data: body });
      await this.log(tx, p, "class.updated", "class", classId, { fields: Object.keys(body) });
      return serialize(updated);
    });
  }

  @Post("sections")
  @RequirePermissions("academic.manage")
  async createSection(@CurrentPrincipal() p: Principal, @Body({ schema: sectionSchema }) body: z.infer<typeof sectionSchema>) {
    return this.db.run(async (tx) => {
      const [c, campus] = [
        await tx.schoolClass.findUnique({ where: { id: body.classId } }),
        await tx.campus.findUnique({ where: { id: body.campusId } }),
      ];
      if (!c || !campus) throw new AppException("NOT_FOUND", "Class or campus not found.");
      if (campus.institutionId !== c.institutionId) throw new AppException("VALIDATION_FAILED", "The campus belongs to a different institution.");
      assertCan(p, "academic.manage", { institutionId: c.institutionId, campusId: campus.id });
      const s = await tx.section.create({ data: { ...body, tenantId: p.tenant!.tenantId } });
      await this.log(tx, p, "section.created", "section", s.id, { class: c.code, name: s.name });
      return serialize(s);
    });
  }

  @Patch("sections/:sectionId")
  @RequirePermissions("academic.manage")
  async updateSection(@CurrentPrincipal() p: Principal, @Param("sectionId", { schema: id }) sectionId: string, @Body({ schema: sectionUpdateSchema }) body: z.infer<typeof sectionUpdateSchema>) {
    return this.db.run(async (tx) => {
      const s = await tx.section.findUnique({ where: { id: sectionId }, include: { class: { select: { institutionId: true } } } });
      if (!s) throw new AppException("NOT_FOUND", "Section not found.");
      assertCan(p, "academic.manage", { institutionId: s.class.institutionId, campusId: s.campusId });
      if (body.campusId) {
        const campus = await tx.campus.findUnique({ where: { id: body.campusId } });
        if (!campus || campus.institutionId !== s.class.institutionId) throw new AppException("VALIDATION_FAILED", "The campus belongs to a different institution.");
      }
      if (body.capacity != null) {
        const enrolled = await tx.enrollment.count({ where: { sectionId, status: "ACTIVE" } });
        if (enrolled > body.capacity) throw new AppException("CONFLICT", `${enrolled} students are already enrolled; capacity can’t be lower.`);
      }
      const updated = await tx.section.update({ where: { id: sectionId }, data: body });
      await this.log(tx, p, "section.updated", "section", sectionId, { fields: Object.keys(body) });
      return serialize(updated);
    });
  }

  // ── Subjects & class-subject mapping ────────────────────────────────────────
  @Get("subjects")
  @RequirePermissions("academic.read")
  async subjects(@CurrentPrincipal() p: Principal, @Query({ schema: byInstitution }) q: z.infer<typeof byInstitution>) {
    return this.db.run(async (tx) =>
      serialize(await tx.subject.findMany({ where: await this.institutionFilter(tx, p, q.institutionId), orderBy: { code: "asc" }, include: { _count: { select: { classes: true } } } })),
    );
  }

  @Post("subjects")
  @RequirePermissions("academic.manage")
  async createSubject(@CurrentPrincipal() p: Principal, @Body({ schema: subjectSchema }) body: z.infer<typeof subjectSchema>) {
    assertCan(p, "academic.manage", { institutionId: body.institutionId });
    return this.db.run(async (tx) => {
      const s = await tx.subject.create({ data: { ...body, tenantId: p.tenant!.tenantId } });
      await this.log(tx, p, "subject.created", "subject", s.id, { code: s.code });
      return serialize(s);
    });
  }

  @Patch("subjects/:subjectId")
  @RequirePermissions("academic.manage")
  async updateSubject(@CurrentPrincipal() p: Principal, @Param("subjectId", { schema: id }) subjectId: string, @Body({ schema: subjectUpdateSchema }) body: z.infer<typeof subjectUpdateSchema>) {
    return this.db.run(async (tx) => {
      const s = await tx.subject.findUnique({ where: { id: subjectId } });
      if (!s) throw new AppException("NOT_FOUND", "Subject not found.");
      assertCan(p, "academic.manage", { institutionId: s.institutionId });
      const updated = await tx.subject.update({ where: { id: subjectId }, data: body });
      await this.log(tx, p, "subject.updated", "subject", subjectId);
      return serialize(updated);
    });
  }

  @Put("classes/:classId/subjects")
  @RequirePermissions("academic.manage")
  async setClassSubjects(@CurrentPrincipal() p: Principal, @Param("classId", { schema: id }) classId: string, @Body({ schema: classSubjectsSchema }) body: z.infer<typeof classSubjectsSchema>) {
    return this.db.run(async (tx) => {
      const c = await tx.schoolClass.findUnique({ where: { id: classId } });
      if (!c) throw new AppException("NOT_FOUND", "Class not found.");
      assertCan(p, "academic.manage", { institutionId: c.institutionId });
      const ids = body.subjects.map((s) => s.subjectId);
      const valid = await tx.subject.count({ where: { id: { in: ids }, institutionId: c.institutionId } });
      if (valid !== ids.length) throw new AppException("VALIDATION_FAILED", "Every subject must belong to the class’s institution.");
      await tx.classSubject.deleteMany({ where: { classId, subjectId: { notIn: ids } } });
      for (const s of body.subjects) {
        await tx.classSubject.upsert({
          where: { tenantId_classId_subjectId: { tenantId: p.tenant!.tenantId, classId, subjectId: s.subjectId } },
          create: { tenantId: p.tenant!.tenantId, classId, ...s },
          update: { isOptional: s.isOptional, sortOrder: s.sortOrder },
        });
      }
      await this.log(tx, p, "class.subjects_set", "class", classId, { count: ids.length });
      return { classId, subjectIds: ids };
    });
  }

  // ── Grading scales (FR-022, BR-005) ─────────────────────────────────────────
  @Get("grading-scales")
  @RequirePermissions("academic.read")
  async gradingScales(@CurrentPrincipal() p: Principal, @Query({ schema: byInstitution }) q: z.infer<typeof byInstitution>) {
    return this.db.run(async (tx) => {
      const scales = await tx.gradingScale.findMany({
        where: await this.institutionFilter(tx, p, q.institutionId),
        orderBy: { code: "asc" },
        include: { versions: { orderBy: { version: "desc" }, include: { bands: true } } },
      });
      return scales.map((s) => {
        const out = serialize(s) as { versions: { bands: { minPercent: number }[] }[] };
        out.versions = out.versions.map((v) => ({ ...v, bands: bandRanges(v.bands) }));
        return out;
      });
    });
  }

  @Post("grading-scales")
  @RequirePermissions("academic.manage")
  async createScale(@CurrentPrincipal() p: Principal, @Body({ schema: gradingScaleSchema }) body: z.infer<typeof gradingScaleSchema>) {
    assertCan(p, "academic.manage", { institutionId: body.institutionId });
    this.assertBandsWithinMax(body.initialVersion.bands, body.maxGradePoint);
    return this.db.run(async (tx) => {
      const tenantId = p.tenant!.tenantId;
      const scale = await tx.gradingScale.create({ data: { tenantId, institutionId: body.institutionId, code: body.code, name: body.name, maxGradePoint: body.maxGradePoint } });
      const v = await this.createVersion(tx, tenantId, scale.id, 1, body.initialVersion);
      await this.log(tx, p, "grading_scale.created", "grading_scale", scale.id, { code: scale.code });
      return { id: scale.id, draftVersionId: v.id };
    });
  }

  @Post("grading-scales/:scaleId/versions")
  @RequirePermissions("academic.manage")
  async newVersion(@CurrentPrincipal() p: Principal, @Param("scaleId", { schema: id }) scaleId: string, @Body({ schema: gradingVersionSchema }) body: z.infer<typeof gradingVersionSchema>) {
    return this.db.run(async (tx) => {
      const scale = await tx.gradingScale.findUnique({ where: { id: scaleId }, include: { versions: { select: { version: true, status: true } } } });
      if (!scale) throw new AppException("NOT_FOUND", "Grading scale not found.");
      assertCan(p, "academic.manage", { institutionId: scale.institutionId });
      if (scale.versions.some((v) => v.status === "DRAFT")) throw new AppException("CONFLICT", "Finish or delete the existing draft first.");
      this.assertBandsWithinMax(body.bands, scale.maxGradePoint.toNumber());
      const next = Math.max(0, ...scale.versions.map((v) => v.version)) + 1;
      const v = await this.createVersion(tx, p.tenant!.tenantId, scaleId, next, body);
      await this.log(tx, p, "grading_version.created", "grading_version", v.id, { version: next });
      return { id: v.id, version: next, status: "DRAFT" };
    });
  }

  @Put("grading-versions/:versionId")
  @RequirePermissions("academic.manage")
  async updateDraft(@CurrentPrincipal() p: Principal, @Param("versionId", { schema: id }) versionId: string, @Body({ schema: gradingVersionSchema }) body: z.infer<typeof gradingVersionSchema>) {
    return this.db.run(async (tx) => {
      const v = await tx.gradingScaleVersion.findUnique({ where: { id: versionId }, include: { gradingScale: true } });
      if (!v) throw new AppException("NOT_FOUND", "Version not found.");
      assertCan(p, "academic.manage", { institutionId: v.gradingScale.institutionId });
      if (v.status !== "DRAFT") throw new AppException("CONFLICT", "Published grading versions are frozen. Create a new version instead.");
      this.assertBandsWithinMax(body.bands, v.gradingScale.maxGradePoint.toNumber());
      await tx.gradeBand.deleteMany({ where: { versionId } });
      await tx.gradeBand.createMany({ data: body.bands.map((b) => ({ ...b, tenantId: v.tenantId, versionId })) });
      await tx.gradingScaleVersion.update({ where: { id: versionId }, data: { effectiveFrom: toDate(body.effectiveFrom), notes: body.notes } });
      await this.log(tx, p, "grading_version.updated", "grading_version", versionId);
      return { id: versionId, status: "DRAFT" };
    });
  }

  @Post("grading-versions/:versionId/publish")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions("academic.manage")
  async publish(@CurrentPrincipal() p: Principal, @Param("versionId", { schema: id }) versionId: string) {
    return this.db.run(async (tx) => {
      const v = await tx.gradingScaleVersion.findUnique({ where: { id: versionId }, include: { gradingScale: true, bands: true } });
      if (!v) throw new AppException("NOT_FOUND", "Version not found.");
      assertCan(p, "academic.manage", { institutionId: v.gradingScale.institutionId });
      if (v.status !== "DRAFT") throw new AppException("CONFLICT", "Only a draft can be published.");
      // Re-validate the stored bands before freezing them.
      const check = gradingVersionSchema.safeParse({
        effectiveFrom: v.effectiveFrom.toISOString().slice(0, 10),
        bands: v.bands.map((b) => ({ letter: b.letter, minPercent: b.minPercent.toNumber(), gradePoint: b.gradePoint.toNumber(), isPass: b.isPass })),
      });
      if (!check.success) throw new AppException("VALIDATION_FAILED", check.error.issues[0]?.message ?? "Invalid bands.");
      await tx.gradingScaleVersion.updateMany({ where: { gradingScaleId: v.gradingScaleId, status: "PUBLISHED" }, data: { status: "RETIRED" } });
      await tx.gradingScaleVersion.update({ where: { id: versionId }, data: { status: "PUBLISHED", publishedAt: new Date(), publishedById: p.userId } });
      await this.log(tx, p, "grading_version.published", "grading_version", versionId, { scale: v.gradingScale.code, version: v.version });
      return { id: versionId, status: "PUBLISHED" };
    });
  }

  @Delete("grading-versions/:versionId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions("academic.manage")
  async deleteDraft(@CurrentPrincipal() p: Principal, @Param("versionId", { schema: id }) versionId: string) {
    await this.db.run(async (tx) => {
      const v = await tx.gradingScaleVersion.findUnique({ where: { id: versionId }, include: { gradingScale: true } });
      if (!v) throw new AppException("NOT_FOUND", "Version not found.");
      assertCan(p, "academic.manage", { institutionId: v.gradingScale.institutionId });
      if (v.status !== "DRAFT") throw new AppException("CONFLICT", "Only drafts can be deleted.");
      await tx.gradingScaleVersion.delete({ where: { id: versionId } });
      await this.log(tx, p, "grading_version.deleted", "grading_version", versionId);
    });
  }

  private assertBandsWithinMax(bands: { gradePoint: number; letter: string }[], max: number) {
    const over = bands.find((b) => b.gradePoint > max);
    if (over) throw new AppException("VALIDATION_FAILED", `Grade point of ${over.letter} exceeds the scale maximum ${max}.`);
  }

  private async createVersion(tx: AppTx, tenantId: string, gradingScaleId: string, version: number, body: z.infer<typeof gradingVersionSchema>) {
    const v = await tx.gradingScaleVersion.create({
      data: { tenantId, gradingScaleId, version, effectiveFrom: toDate(body.effectiveFrom), notes: body.notes },
    });
    await tx.gradeBand.createMany({ data: body.bands.map((b) => ({ ...b, tenantId, versionId: v.id })) });
    return v;
  }
}
