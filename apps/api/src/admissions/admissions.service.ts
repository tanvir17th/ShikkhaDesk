import { Inject, Injectable } from "@nestjs/common";
import {
  ADMISSION_TRANSITIONS,
  DEFAULT_ADMISSION_CHECKLIST,
  type AdmissionApplicationInput,
  type admissionConvertSchema,
  type admissionDocumentUpdateSchema,
  type admissionListQuerySchema,
  type admissionTransitionSchema,
  type onlineApplicationSchema,
} from "@shikkhadesk/shared";
import type { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import { can } from "../authz/access-policy.js";
import { visibleInstitutionIds } from "../authz/institution-scope.js";
import type { Principal } from "../authz/principal.js";
import { assertCan } from "../authz/scope.js";
import { AppException } from "../common/app-exception.js";
import { formatStudentNo, nextNumber } from "../common/counters.js";
import { toDate, todayIso } from "../common/dates.js";
import { serialize } from "../common/serialize.js";
import type { AppTx, ControlPrismaClient } from "../database/prisma.factory.js";
import { TenantDb } from "../database/tenant-db.service.js";
import { CONTROL_DB } from "../database/tokens.js";
import type { AdmissionStatus, Prisma } from "../generated/prisma/client.js";
import { FilesService } from "../files/files.service.js";

type ListQuery = z.infer<typeof admissionListQuerySchema>;

const fmtNo = (year: number, n: number) => `ADM-${year}-${String(n).padStart(6, "0")}`;

/** FR-034 – FR-037. */
@Injectable()
export class AdmissionsService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    @Inject(CONTROL_DB) private readonly control: ControlPrismaClient,
  ) {}

  // ── Shared intake ────────────────────────────────────────────────────────────
  private async insert(tx: AppTx, tenantId: string, institutionId: string, input: AdmissionApplicationInput, source: "ONLINE" | "STAFF", createdById: string | null, idempotencyKey?: string) {
    const year = await tx.academicYear.findUnique({ where: { id: input.academicYearId } });
    const klass = await tx.schoolClass.findUnique({ where: { id: input.classId } });
    if (!year || !klass || year.institutionId !== institutionId || klass.institutionId !== institutionId || !klass.isActive) {
      throw new AppException("VALIDATION_FAILED", "Choose a class and academic year of this institution.");
    }
    const y = new Date().getUTCFullYear();
    const app = await tx.admissionApplication.create({
      data: {
        tenantId, institutionId, academicYearId: input.academicYearId, classId: input.classId, campusId: input.campusId ?? null,
        number: fmtNo(y, await nextNumber(tx, `admission:${y}`)), source,
        fullName: input.fullName, fullNameBn: input.fullNameBn, dateOfBirth: toDate(input.dateOfBirth), gender: input.gender,
        birthRegNo: input.birthRegNo, previousSchool: input.previousSchool, previousResult: input.previousResult, address: input.address,
        guardianName: input.guardianName, guardianPhone: input.guardianPhone, guardianEmail: input.guardianEmail ?? null,
        guardianRelationship: input.guardianRelationship, idempotencyKey: idempotencyKey ?? null, createdById,
        documents: { create: DEFAULT_ADMISSION_CHECKLIST.map((d) => ({ kind: d.kind, required: d.required })) },
        history: { create: { fromStatus: null, toStatus: "SUBMITTED", note: source === "ONLINE" ? "Submitted online" : "Entered by staff", changedById: createdById } },
      },
      select: { id: true, number: true, status: true },
    });
    await this.audit.inTenant(tx, { tenantId, action: "admission.submitted", actorType: createdById ? "USER" : "SYSTEM", targetType: "admission", targetId: app.id, metadata: { number: app.number, source } });
    return app;
  }

  async create(p: Principal, institutionId: string, input: AdmissionApplicationInput) {
    assertCan(p, "admission.manage", { institutionId, campusId: input.campusId ?? null });
    return this.db.run(async (tx) => serialize(await this.insert(tx, p.tenant!.tenantId, institutionId, input, "STAFF", p.userId)));
  }

  /** Public form. The tenant comes from the slug; the institution from its code — never from ids. */
  private async resolvePublic(tenantSlug: string, institutionCode?: string) {
    const tenant = await this.control.tenant.findUnique({ where: { slug: tenantSlug }, select: { id: true, name: true, status: true } });
    if (!tenant || !["ACTIVE", "TRIAL"].includes(tenant.status)) throw new AppException("NOT_FOUND", "Admissions are not open here.");
    const institutions = await this.control.institution.findMany({
      where: { tenantId: tenant.id, ...(institutionCode ? { code: institutionCode } : {}) },
      select: { id: true, code: true, name: true, nameBn: true },
      orderBy: { name: "asc" },
    });
    if (!institutions.length) throw new AppException("NOT_FOUND", "Admissions are not open here.");
    return { tenant, institutions };
  }

  async publicOptions(tenantSlug: string) {
    const { tenant, institutions } = await this.resolvePublic(tenantSlug);
    return this.db.runAsSystem(tenant.id, async (tx) => {
      const ids = institutions.map((i) => i.id);
      const years = await tx.academicYear.findMany({ where: { institutionId: { in: ids }, endDate: { gte: toDate(todayIso()) } }, orderBy: { startDate: "asc" }, select: { id: true, institutionId: true, name: true } });
      const classes = await tx.schoolClass.findMany({ where: { institutionId: { in: ids }, isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, institutionId: true, name: true, nameBn: true } });
      const campuses = await tx.campus.findMany({ where: { institutionId: { in: ids }, isActive: true }, select: { id: true, institutionId: true, name: true } });
      return { organisation: tenant.name, institutions, years, classes, campuses };
    });
  }

  async submitOnline(tenantSlug: string, input: z.infer<typeof onlineApplicationSchema>) {
    if (input.website) throw new AppException("VALIDATION_FAILED", "Submission rejected.");
    const { tenant, institutions } = await this.resolvePublic(tenantSlug, input.institutionCode);
    const { institutionCode: _c, website: _w, idempotencyKey, ...data } = input;
    const replay = () =>
      this.db.runAsSystem(tenant.id, (tx) =>
        tx.admissionApplication.findUnique({ where: { tenantId_idempotencyKey: { tenantId: tenant.id, idempotencyKey } }, select: { number: true, status: true } }),
      );
    const existing = await replay();
    if (existing) return { ...existing, replayed: true };
    try {
      const app = await this.db.runAsSystem(tenant.id, (tx) => this.insert(tx, tenant.id, institutions[0]!.id, data, "ONLINE", null, idempotencyKey));
      return { number: app.number, status: app.status };
    } catch (e) {
      const again = await replay();
      if (again) return { ...again, replayed: true };
      throw e;
    }
  }

  /** Applicants can check progress with their number + the guardian phone they gave (no other data). */
  async publicStatus(tenantSlug: string, number: string, phone: string) {
    const { tenant } = await this.resolvePublic(tenantSlug);
    const app = await this.db.runAsSystem(tenant.id, (tx) =>
      tx.admissionApplication.findUnique({ where: { tenantId_number: { tenantId: tenant.id, number: number.toUpperCase() } }, select: { number: true, status: true, guardianPhone: true, fullName: true, class: { select: { name: true, nameBn: true } } } }),
    );
    if (!app || app.guardianPhone !== phone) return { found: false as const };
    return { found: true as const, number: app.number, status: app.status, applicant: app.fullName.split(/\s+/)[0], class: app.class };
  }

  // ── Staff views ──────────────────────────────────────────────────────────────
  async list(p: Principal, q: ListQuery) {
    return this.db.run(async (tx) => {
      const ids = await visibleInstitutionIds(tx, p, "admission.read");
      const where: Prisma.AdmissionApplicationWhereInput = {
        ...(ids ? { institutionId: { in: ids } } : {}),
        ...(q.status ? { status: q.status } : {}),
        ...(q.classId ? { classId: q.classId } : {}),
        ...(q.academicYearId ? { academicYearId: q.academicYearId } : {}),
        ...(q.q ? { OR: [{ number: { contains: q.q, mode: "insensitive" } }, { fullName: { contains: q.q, mode: "insensitive" } }, { guardianPhone: { contains: q.q } }] } : {}),
      };
      const [total, items, counts] = [
        await tx.admissionApplication.count({ where }),
        await tx.admissionApplication.findMany({
          where, orderBy: { submittedAt: "desc" }, skip: (q.page - 1) * q.pageSize, take: q.pageSize,
          select: {
            id: true, number: true, status: true, source: true, fullName: true, fullNameBn: true, guardianName: true, guardianPhone: true, submittedAt: true,
            class: { select: { id: true, name: true, nameBn: true } }, academicYear: { select: { name: true } },
            documents: { select: { required: true, status: true } },
          },
        }),
        await tx.admissionApplication.groupBy({ by: ["status"], where: ids ? { institutionId: { in: ids } } : {}, _count: true }),
      ];
      return serialize({
        total, page: q.page, pageSize: q.pageSize,
        counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
        items: items.map(({ documents, ...a }) => ({ ...a, requiredDocs: documents.filter((d) => d.required).length, verifiedDocs: documents.filter((d) => d.required && d.status === "VERIFIED").length })),
      });
    });
  }

  private async load(tx: AppTx, p: Principal, id: string, perm: "admission.read" | "admission.manage") {
    const a = await tx.admissionApplication.findUnique({ where: { id } });
    if (!a || !can(p, perm, { institutionId: a.institutionId, campusId: a.campusId })) throw new AppException("NOT_FOUND", "Application not found.");
    return a;
  }

  async get(p: Principal, id: string) {
    return this.db.run(async (tx) => {
      await this.load(tx, p, id, "admission.read");
      const a = await tx.admissionApplication.findUniqueOrThrow({
        where: { id },
        include: {
          class: { select: { id: true, name: true, nameBn: true, sections: { where: { isActive: true }, select: { id: true, name: true, capacity: true, campus: { select: { id: true, name: true } } } } } },
          academicYear: { select: { id: true, name: true } },
          campus: { select: { id: true, name: true } },
          documents: { orderBy: { kind: "asc" }, include: { file: { select: { id: true, fileName: true, contentType: true } } } },
          history: { orderBy: { changedAt: "asc" } },
          student: { select: { id: true, studentNo: true } },
        },
      });
      const userIds = [...new Set(a.history.map((h) => h.changedById).filter((x): x is string => !!x))];
      const users = await tx.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } });
      const name = new Map(users.map((u) => [u.id, u.fullName]));
      const canManage = can(p, "admission.manage", { institutionId: a.institutionId, campusId: a.campusId });
      const docsReady = a.documents.every((d) => !d.required || d.status === "VERIFIED");
      return serialize({
        ...a,
        idempotencyKey: undefined,
        history: a.history.map((h) => ({ ...h, changedByName: h.changedById ? (name.get(h.changedById) ?? null) : null })),
        docsReady,
        can: { manage: canManage, convert: canManage && a.status === "ACCEPTED" && docsReady },
      });
    });
  }

  async transition(p: Principal, id: string, input: z.infer<typeof admissionTransitionSchema>) {
    const tenantId = p.tenant!.tenantId;
    return this.db.run(async (tx) => {
      const a = await this.load(tx, p, id, "admission.manage");
      await tx.$queryRaw`SELECT 1 FROM admission_applications WHERE id = ${id}::uuid FOR UPDATE`;
      if (!ADMISSION_TRANSITIONS[a.status].includes(input.to)) {
        throw new AppException("CONFLICT", `An application can’t move from ${a.status.toLowerCase()} to ${input.to.toLowerCase()}.`);
      }
      await tx.admissionStatusHistory.create({ data: { tenantId, applicationId: id, fromStatus: a.status, toStatus: input.to, note: input.note, changedById: p.userId } });
      const row = await tx.admissionApplication.update({ where: { id }, data: { status: input.to, decisionNote: input.note } });
      await this.audit.inTenant(tx, { tenantId, action: "admission.status_changed", targetType: "admission", targetId: id, metadata: { from: a.status, to: input.to, note: input.note } });
      return serialize({ id: row.id, status: row.status });
    });
  }

  async updateDocument(p: Principal, id: string, documentId: string, input: z.infer<typeof admissionDocumentUpdateSchema>) {
    const tenantId = p.tenant!.tenantId;
    return this.db.run(async (tx) => {
      await this.load(tx, p, id, "admission.manage");
      const doc = await tx.admissionDocument.findUnique({ where: { id: documentId } });
      if (!doc || doc.applicationId !== id) throw new AppException("NOT_FOUND", "Checklist item not found.");
      if (input.fileId) await this.files.assertAttachable(tx, input.fileId, "ADMISSION_DOCUMENT");
      const row = await tx.admissionDocument.update({
        where: { id: documentId },
        data: {
          status: input.status, note: input.note, ...(input.fileId !== undefined ? { fileId: input.fileId } : {}),
          verifiedById: input.status === "PENDING" ? null : p.userId, verifiedAt: input.status === "PENDING" ? null : new Date(),
        },
      });
      await this.audit.inTenant(tx, { tenantId, action: "admission.document_checked", targetType: "admission", targetId: id, metadata: { kind: doc.kind, status: input.status } });
      return serialize(row);
    });
  }

  /**
   * FR-037: ACCEPTED → active Student + Enrollment, exactly once. A repeated click (or a
   * concurrent one) returns the student created the first time.
   */
  async convert(p: Principal, id: string, input: z.infer<typeof admissionConvertSchema>) {
    const tenantId = p.tenant!.tenantId;
    return this.db.run(async (tx) => {
      await this.load(tx, p, id, "admission.manage");
      await tx.$queryRaw`SELECT 1 FROM admission_applications WHERE id = ${id}::uuid FOR UPDATE`;
      const a = await tx.admissionApplication.findUniqueOrThrow({ where: { id }, include: { documents: true } });
      if (a.status === "ENROLLED") {
        const s = await tx.student.findUniqueOrThrow({ where: { id: a.studentId! }, select: { id: true, studentNo: true } });
        return { studentId: s.id, studentNo: s.studentNo, enrollmentId: a.enrollmentId, replayed: true };
      }
      if (a.status !== "ACCEPTED") throw new AppException("CONFLICT", "Only accepted applications can be converted.");
      if (a.documents.some((d) => d.required && d.status !== "VERIFIED")) throw new AppException("CONFLICT", "Verify every required document first.");

      const section = await tx.section.findUnique({ where: { id: input.sectionId }, include: { class: true } });
      if (!section || section.classId !== a.classId || !section.isActive) throw new AppException("VALIDATION_FAILED", "Choose an active section of the applied class.");
      assertCan(p, "student.manage", { institutionId: a.institutionId, campusId: section.campusId });
      if (section.capacity != null) {
        const n = await tx.enrollment.count({ where: { sectionId: section.id, academicYearId: a.academicYearId, status: "ACTIVE" } });
        if (n >= section.capacity) throw new AppException("CONFLICT", `Section ${section.name} is full (${section.capacity}).`);
      }

      const admitted = toDate(input.admissionDate);
      const studentNo = formatStudentNo(admitted.getUTCFullYear(), await nextNumber(tx, `student:${admitted.getUTCFullYear()}`));
      const student = await tx.student.create({
        data: {
          tenantId, institutionId: a.institutionId, studentNo, fullName: a.fullName, fullNameBn: a.fullNameBn, dateOfBirth: a.dateOfBirth, gender: a.gender,
          birthRegNo: a.birthRegNo, presentAddress: a.address, status: "ACTIVE", admissionDate: admitted, createdById: p.userId,
        },
      });
      await tx.studentStatusHistory.create({ data: { tenantId, studentId: student.id, fromStatus: null, toStatus: "ACTIVE", reason: `Admitted via ${a.number}`, effectiveDate: admitted, changedById: p.userId } });
      // Sibling case: the guardian's phone is the tenant-unique key — link instead of duplicating.
      const guardian =
        (await tx.guardian.findUnique({ where: { tenantId_phone: { tenantId, phone: a.guardianPhone } }, select: { id: true } })) ??
        (await tx.guardian.create({ data: { tenantId, fullName: a.guardianName, phone: a.guardianPhone, email: a.guardianEmail, address: a.address }, select: { id: true } }));
      await tx.studentGuardian.create({ data: { tenantId, studentId: student.id, guardianId: guardian.id, relationship: a.guardianRelationship, isPrimary: true } });
      const enrollment = await tx.enrollment.create({
        data: { tenantId, studentId: student.id, academicYearId: a.academicYearId, classId: a.classId, sectionId: section.id, rollNo: input.rollNo ?? null, enrolledOn: admitted, createdById: p.userId },
      });
      await tx.admissionStatusHistory.create({ data: { tenantId, applicationId: id, fromStatus: "ACCEPTED", toStatus: "ENROLLED", note: `Student ${studentNo}`, changedById: p.userId } });
      await tx.admissionApplication.update({ where: { id }, data: { status: "ENROLLED", studentId: student.id, enrollmentId: enrollment.id, convertedAt: new Date(), convertedById: p.userId } });
      await this.audit.inTenant(tx, { tenantId, action: "admission.converted", targetType: "admission", targetId: id, metadata: { number: a.number, studentNo, sectionId: section.id } });
      return { studentId: student.id, studentNo, enrollmentId: enrollment.id, replayed: false };
    });
  }

  statusCounts(p: Principal) {
    return this.db.run(async (tx) => {
      const ids = await visibleInstitutionIds(tx, p, "admission.read");
      const rows = await tx.admissionApplication.groupBy({ by: ["status"], where: ids ? { institutionId: { in: ids } } : {}, _count: true });
      return Object.fromEntries(rows.map((r) => [r.status, r._count])) as Partial<Record<AdmissionStatus, number>>;
    });
  }
}
