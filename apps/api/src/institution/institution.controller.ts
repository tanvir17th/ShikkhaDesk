import { Body, Controller, Get, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import {
  campusSchema,
  campusUpdateSchema,
  departmentSchema,
  departmentUpdateSchema,
  institutionProfileSchema, patchOf,
} from "@shikkhadesk/shared";
import { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import { CurrentPrincipal, RequirePermissions } from "../authz/decorators.js";
import { visibleInstitutionIds } from "../authz/institution-scope.js";
import type { Principal } from "../authz/principal.js";
import { assertCan } from "../authz/scope.js";
import { AppException } from "../common/app-exception.js";
import { serialize } from "../common/serialize.js";
import { TenantDb } from "../database/tenant-db.service.js";
import { FilesService } from "../files/files.service.js";

const id = z.uuid();
const profileUpdate = patchOf(institutionProfileSchema);

/** FR-017 – FR-019. */
@ApiTags("institution")
@ApiBearerAuth()
@Controller({ path: "tenant", version: "1" })
export class InstitutionController {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
    private readonly files: FilesService,
  ) {}

  @Get("institutions/:institutionId")
  @RequirePermissions("institution.read", { institutionParam: "institutionId" })
  async get(@Param("institutionId", { schema: id }) institutionId: string) {
    const inst = await this.db.run((tx) =>
      tx.institution.findUniqueOrThrow({
        where: { id: institutionId },
        include: {
          campuses: { orderBy: { code: "asc" } },
          departments: { orderBy: { name: "asc" } },
          _count: { select: { students: true, classes: true } },
        },
      }),
    );
    return serialize(inst);
  }

  @Patch("institutions/:institutionId")
  @RequirePermissions("institution.manage", { institutionParam: "institutionId" })
  async update(
    @CurrentPrincipal() p: Principal,
    @Param("institutionId", { schema: id }) institutionId: string,
    @Body({ schema: profileUpdate }) body: z.infer<typeof profileUpdate>,
  ) {
    return this.db.run(async (tx) => {
      if (body.logoFileId) await this.files.assertAttachable(tx, body.logoFileId, "INSTITUTION_LOGO");
      const updated = await tx.institution.update({ where: { id: institutionId }, data: body });
      await this.audit.inTenant(tx, {
        tenantId: p.tenant!.tenantId,
        action: "institution.updated",
        targetType: "institution",
        targetId: institutionId,
        metadata: { fields: Object.keys(body) },
      });
      return serialize(updated);
    });
  }

  // ── Campuses (FR-018) ───────────────────────────────────────────────────────
  @Post("campuses")
  @RequirePermissions("campus.manage")
  async createCampus(@CurrentPrincipal() p: Principal, @Body({ schema: campusSchema }) body: z.infer<typeof campusSchema>) {
    assertCan(p, "campus.manage", { institutionId: body.institutionId });
    return this.db.run(async (tx) => {
      // FR-014: plan entitlement — campus limit.
      const limit = await tx.subscriptionEntitlement.findFirst({
        where: { featureKey: "max_campuses", subscription: { status: { in: ["TRIALING", "ACTIVE", "PAST_DUE", "GRACE"] } } },
        select: { limitValue: true },
      });
      if (limit?.limitValue != null && (await tx.campus.count()) >= limit.limitValue) {
        throw new AppException("CONFLICT", `Your plan allows ${limit.limitValue} campus${limit.limitValue === 1 ? "" : "es"}. Upgrade to add more.`);
      }
      const campus = await tx.campus.create({ data: { ...body, tenantId: p.tenant!.tenantId } });
      await this.audit.inTenant(tx, { tenantId: p.tenant!.tenantId, action: "campus.created", targetType: "campus", targetId: campus.id });
      return serialize(campus);
    });
  }

  @Patch("campuses/:campusId")
  @RequirePermissions("campus.manage", { campusParam: "campusId" })
  async updateCampus(
    @CurrentPrincipal() p: Principal,
    @Param("campusId", { schema: id }) campusId: string,
    @Body({ schema: campusUpdateSchema }) body: z.infer<typeof campusUpdateSchema>,
  ) {
    return this.db.run(async (tx) => {
      const campus = await tx.campus.update({ where: { id: campusId }, data: body });
      await this.audit.inTenant(tx, { tenantId: p.tenant!.tenantId, action: "campus.updated", targetType: "campus", targetId: campusId, metadata: { fields: Object.keys(body) } });
      return serialize(campus);
    });
  }

  // ── Departments (FR-019) ────────────────────────────────────────────────────
  @Get("departments")
  @RequirePermissions("institution.read")
  async departments(@CurrentPrincipal() p: Principal, @Query({ schema: z.object({ institutionId: z.uuid().optional() }) }) q: { institutionId?: string }) {
    return this.db.run(async (tx) => {
      const visible = await visibleInstitutionIds(tx, p, "institution.read");
      const rows = await tx.department.findMany({
        where: {
          ...(q.institutionId ? { institutionId: q.institutionId } : {}),
          ...(visible ? { institutionId: { in: q.institutionId ? visible.filter((v) => v === q.institutionId) : visible } } : {}),
        },
        orderBy: { name: "asc" },
        include: { _count: { select: { employees: true } } },
      });
      return serialize(rows);
    });
  }

  @Post("departments")
  @RequirePermissions("institution.manage")
  async createDepartment(@CurrentPrincipal() p: Principal, @Body({ schema: departmentSchema }) body: z.infer<typeof departmentSchema>) {
    assertCan(p, "institution.manage", { institutionId: body.institutionId });
    return this.db.run(async (tx) => {
      const d = await tx.department.create({ data: { ...body, tenantId: p.tenant!.tenantId } });
      await this.audit.inTenant(tx, { tenantId: p.tenant!.tenantId, action: "department.created", targetType: "department", targetId: d.id });
      return serialize(d);
    });
  }

  @Patch("departments/:departmentId")
  @RequirePermissions("institution.manage")
  async updateDepartment(
    @CurrentPrincipal() p: Principal,
    @Param("departmentId", { schema: id }) departmentId: string,
    @Body({ schema: departmentUpdateSchema }) body: z.infer<typeof departmentUpdateSchema>,
  ) {
    return this.db.run(async (tx) => {
      const existing = await tx.department.findUnique({ where: { id: departmentId }, select: { institutionId: true } });
      if (!existing) throw new AppException("NOT_FOUND", "Department not found.");
      assertCan(p, "institution.manage", { institutionId: existing.institutionId });
      const d = await tx.department.update({ where: { id: departmentId }, data: body });
      await this.audit.inTenant(tx, { tenantId: p.tenant!.tenantId, action: "department.updated", targetType: "department", targetId: d.id });
      return serialize(d);
    });
  }
}
