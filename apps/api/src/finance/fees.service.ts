import { Injectable } from "@nestjs/common";
import type { bulkInvoiceSchema, concessionDecisionSchema, concessionRequestSchema, feeStructureSchema, feeTypeSchema, manualInvoiceSchema } from "@shikkhadesk/shared";
import type { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import { can } from "../authz/access-policy.js";
import { visibleInstitutionIds } from "../authz/institution-scope.js";
import type { Principal } from "../authz/principal.js";
import { assertCan } from "../authz/scope.js";
import { AppException } from "../common/app-exception.js";
import { nextNumber } from "../common/counters.js";
import { toDate } from "../common/dates.js";
import { serialize } from "../common/serialize.js";
import type { AppTx } from "../database/prisma.factory.js";
import { TenantDb } from "../database/tenant-db.service.js";
import type { InvoiceStatus, Prisma } from "../generated/prisma/client.js";
import { assertStudentFinance, formatDocNo, invoiceScopeWhere } from "./finance-access.js";

type FeeTypeInput = z.infer<typeof feeTypeSchema>;
type FeeStructureInput = z.infer<typeof feeStructureSchema>;
type BulkInput = z.infer<typeof bulkInvoiceSchema>;
type ManualInput = z.infer<typeof manualInvoiceSchema>;

const outstanding = (i: { amountMinor: bigint; discountMinor: bigint; paidMinor: bigint }) => i.amountMinor - i.discountMinor - i.paidMinor;

export async function issueInvoiceNumber(tx: AppTx, issueDate: string) {
  const year = Number(issueDate.slice(0, 4));
  return formatDocNo("INV", year, await nextNumber(tx, `invoice:${year}`));
}

/** FR-061 – FR-063: fee configuration, invoicing, concessions. */
@Injectable()
export class FeesService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
  ) {}

  // ── Fee types ────────────────────────────────────────────────────────────────
  async listFeeTypes(p: Principal, institutionId?: string) {
    return this.db.run(async (tx) => {
      const ids = await visibleInstitutionIds(tx, p, "finance.read");
      const rows = await tx.feeType.findMany({
        where: { ...(institutionId ? { institutionId } : {}), ...(ids ? { institutionId: { in: institutionId ? ids.filter((i) => i === institutionId) : ids } } : {}) },
        orderBy: [{ isActive: "desc" }, { category: "asc" }, { code: "asc" }],
      });
      return serialize(rows);
    });
  }

  async createFeeType(p: Principal, input: FeeTypeInput) {
    assertCan(p, "fee.manage", { institutionId: input.institutionId });
    return this.db.run(async (tx) => {
      const row = await tx.feeType.create({ data: { ...input, tenantId: p.tenant!.tenantId } });
      await this.audit.inTenant(tx, { tenantId: p.tenant!.tenantId, action: "fee_type.created", targetType: "fee_type", targetId: row.id, metadata: { code: row.code } });
      return serialize(row);
    });
  }

  async updateFeeType(p: Principal, id: string, input: Partial<Pick<FeeTypeInput, "name" | "nameBn" | "isActive">>) {
    return this.db.run(async (tx) => {
      const ft = await tx.feeType.findUnique({ where: { id } });
      if (!ft) throw new AppException("NOT_FOUND", "Fee type not found.");
      assertCan(p, "fee.manage", { institutionId: ft.institutionId });
      const row = await tx.feeType.update({ where: { id }, data: { name: input.name, nameBn: input.nameBn, isActive: input.isActive } });
      await this.audit.inTenant(tx, { tenantId: p.tenant!.tenantId, action: "fee_type.updated", targetType: "fee_type", targetId: id, metadata: { changes: Object.keys(input) } });
      return serialize(row);
    });
  }

  // ── Fee structures ───────────────────────────────────────────────────────────
  async listStructures(p: Principal, q: { academicYearId?: string; classId?: string }) {
    return this.db.run(async (tx) => {
      const ids = await visibleInstitutionIds(tx, p, "finance.read");
      const rows = await tx.feeStructure.findMany({
        where: { academicYearId: q.academicYearId, classId: q.classId, ...(ids ? { institutionId: { in: ids } } : {}) },
        include: {
          class: { select: { id: true, code: true, name: true, nameBn: true, level: true } },
          campus: { select: { id: true, name: true } },
          academicYear: { select: { id: true, name: true } },
          items: { orderBy: { sortOrder: "asc" }, include: { feeType: { select: { id: true, code: true, name: true, nameBn: true, category: true, frequency: true } } } },
        },
        orderBy: [{ class: { sortOrder: "asc" } }, { name: "asc" }],
      });
      return serialize(rows.map((s) => ({ ...s, totalMinor: s.items.reduce((a, i) => a + i.amountMinor, 0n) })));
    });
  }

  private structureItems(items: FeeStructureInput["items"]) {
    // Nested under a composite (tenant_id, …) relation: tenant_id is inherited from the parent.
    return items.map((i, n) => ({ feeTypeId: i.feeTypeId, label: i.label, amountMinor: i.amountMinor, sortOrder: n }));
  }

  async createStructure(p: Principal, input: FeeStructureInput) {
    assertCan(p, "fee.manage", { institutionId: input.institutionId, campusId: input.campusId ?? null });
    const tenantId = p.tenant!.tenantId;
    return this.db.run(async (tx) => {
      const row = await tx.feeStructure.create({
        data: {
          tenantId, institutionId: input.institutionId, academicYearId: input.academicYearId, classId: input.classId,
          campusId: input.campusId ?? null, name: input.name,
          items: { create: this.structureItems(input.items) },
        },
        include: { items: true },
      });
      await this.audit.inTenant(tx, { tenantId, action: "fee_structure.created", targetType: "fee_structure", targetId: row.id, metadata: { items: row.items.length } });
      return serialize(row);
    });
  }

  /** Issued invoices copy their amounts, so editing a structure never changes existing bills. */
  async updateStructure(p: Principal, id: string, input: FeeStructureInput) {
    const tenantId = p.tenant!.tenantId;
    return this.db.run(async (tx) => {
      const s = await tx.feeStructure.findUnique({ where: { id } });
      if (!s) throw new AppException("NOT_FOUND", "Fee structure not found.");
      assertCan(p, "fee.manage", { institutionId: s.institutionId, campusId: s.campusId });
      if (input.institutionId !== s.institutionId) throw new AppException("VALIDATION_FAILED", "A structure can’t move to another institution.");
      await tx.feeStructureItem.deleteMany({ where: { feeStructureId: id } });
      const row = await tx.feeStructure.update({
        where: { id },
        data: {
          academicYearId: input.academicYearId, classId: input.classId, campusId: input.campusId ?? null, name: input.name,
          items: { create: this.structureItems(input.items) },
        },
        include: { items: true },
      });
      await this.audit.inTenant(tx, { tenantId, action: "fee_structure.updated", targetType: "fee_structure", targetId: id, metadata: { items: row.items.length } });
      return serialize(row);
    });
  }

  async deleteStructure(p: Principal, id: string) {
    return this.db.run(async (tx) => {
      const s = await tx.feeStructure.findUnique({ where: { id } });
      if (!s) throw new AppException("NOT_FOUND", "Fee structure not found.");
      assertCan(p, "fee.manage", { institutionId: s.institutionId, campusId: s.campusId });
      await tx.feeStructure.delete({ where: { id } });
      await this.audit.inTenant(tx, { tenantId: p.tenant!.tenantId, action: "fee_structure.deleted", targetType: "fee_structure", targetId: id, metadata: { name: s.name } });
      return { ok: true };
    });
  }

  // ── Invoices ─────────────────────────────────────────────────────────────────
  /**
   * FR-062 bulk generation. Idempotent per (student, structure, period) through the
   * UNIQUE billing key — re-running the same month never double-bills (BR-009).
   */
  async bulkGenerate(p: Principal, input: BulkInput) {
    const tenantId = p.tenant!.tenantId;
    return this.db.run(
      async (tx) => {
        const s = await tx.feeStructure.findUnique({ where: { id: input.feeStructureId }, include: { items: { orderBy: { sortOrder: "asc" } }, academicYear: true } });
        if (!s) throw new AppException("NOT_FOUND", "Fee structure not found.");
        assertCan(p, "invoice.manage", { institutionId: s.institutionId, campusId: s.campusId });
        const chosen = s.items.filter((i) => input.itemIds.includes(i.id));
        if (chosen.length !== new Set(input.itemIds).size) throw new AppException("VALIDATION_FAILED", "Some fee lines don’t belong to this structure.");
        const total = chosen.reduce((a, i) => a + i.amountMinor, 0n);
        const billingKey = `${s.id}:${input.period}`;

        const enrollments = await tx.enrollment.findMany({
          where: {
            academicYearId: s.academicYearId, classId: s.classId, status: "ACTIVE",
            ...(input.sectionId ? { sectionId: input.sectionId } : {}),
            ...(s.campusId ? { section: { campusId: s.campusId } } : {}),
          },
          orderBy: [{ section: { name: "asc" } }, { rollNo: { sort: "asc", nulls: "last" } }],
          select: { id: true, rollNo: true, studentId: true, section: { select: { name: true, campusId: true } }, student: { select: { studentNo: true, fullName: true, fullNameBn: true, status: true } } },
        });
        const billed = new Set(
          (await tx.invoice.findMany({ where: { billingKey, studentId: { in: enrollments.map((e) => e.studentId) } }, select: { studentId: true } })).map((i) => i.studentId),
        );
        const rows = enrollments.map((e) => ({
          studentId: e.studentId, enrollmentId: e.id, studentNo: e.student.studentNo, fullName: e.student.fullName, fullNameBn: e.student.fullNameBn,
          section: e.section.name, rollNo: e.rollNo, totalMinor: total, alreadyBilled: billed.has(e.studentId),
        }));
        const toCreate = rows.filter((r) => !r.alreadyBilled);
        const summary = {
          structure: { id: s.id, name: s.name }, period: input.period, billingKey,
          students: rows.length, toCreate: toCreate.length, skipped: rows.length - toCreate.length,
          perStudentMinor: total, totalMinor: total * BigInt(toCreate.length),
        };
        if (input.dryRun) return serialize({ dryRun: true, ...summary, rows });

        const created: string[] = [];
        for (const r of toCreate) {
          const inv = await tx.invoice.create({
            data: {
              tenantId, institutionId: s.institutionId, academicYearId: s.academicYearId, studentId: r.studentId, enrollmentId: r.enrollmentId,
              number: await issueInvoiceNumber(tx, input.issueDate), billingKey,
              issueDate: toDate(input.issueDate), dueDate: toDate(input.dueDate), createdById: p.userId,
              note: `${s.name} — ${input.period}`,
              items: { create: chosen.map((i, n) => ({ feeTypeId: i.feeTypeId, description: i.label, amountMinor: i.amountMinor, sortOrder: n })) },
            },
            select: { id: true },
          });
          created.push(inv.id);
        }
        await this.audit.inTenant(tx, {
          tenantId, action: "invoice.bulk_generated", targetType: "fee_structure", targetId: s.id,
          metadata: { period: input.period, created: created.length, skipped: summary.skipped, totalMinor: summary.totalMinor.toString() },
        });
        return serialize({ dryRun: false, ...summary, created: created.length });
      },
      undefined,
      { timeoutMs: 120_000 },
    );
  }

  async createManual(p: Principal, input: ManualInput) {
    const tenantId = p.tenant!.tenantId;
    return this.db.run(async (tx) => {
      const st = await tx.student.findUnique({ where: { id: input.studentId }, select: { id: true, institutionId: true } });
      if (!st) throw new AppException("NOT_FOUND", "Student not found.");
      await assertStudentFinance(tx, p, "invoice.manage", st);
      const enr = await tx.enrollment.findFirst({ where: { studentId: st.id, status: "ACTIVE" }, select: { id: true, academicYearId: true } });
      const year =
        enr?.academicYearId ??
        (await tx.academicYear.findFirst({ where: { institutionId: st.institutionId, startDate: { lte: toDate(input.issueDate) }, endDate: { gte: toDate(input.issueDate) } }, select: { id: true } }))?.id;
      if (!year) throw new AppException("VALIDATION_FAILED", "No academic year covers the issue date.");
      const inv = await tx.invoice.create({
        data: {
          tenantId, institutionId: st.institutionId, academicYearId: year, studentId: st.id, enrollmentId: enr?.academicYearId === year ? enr.id : null,
          number: await issueInvoiceNumber(tx, input.issueDate), issueDate: toDate(input.issueDate), dueDate: toDate(input.dueDate),
          note: input.note ?? null, createdById: p.userId,
          items: { create: input.items.map((i, n) => ({ feeTypeId: i.feeTypeId, description: i.description, amountMinor: i.amountMinor, sortOrder: n })) },
        },
        select: { id: true, number: true, subtotalMinor: true },
      });
      await this.audit.inTenant(tx, { tenantId, action: "invoice.created", targetType: "invoice", targetId: inv.id, metadata: { number: inv.number, subtotalMinor: inv.subtotalMinor.toString() } });
      return serialize(inv);
    });
  }

  async listInvoices(p: Principal, q: { studentId?: string; status?: InvoiceStatus; q?: string; overdue?: boolean; page: number; pageSize: number }) {
    return this.db.run(async (tx) => {
      const today = new Date();
      const where: Prisma.InvoiceWhereInput = {
        AND: [
          invoiceScopeWhere(p, "finance.read"),
          q.studentId ? { studentId: q.studentId } : {},
          q.status ? { status: q.status } : {},
          q.overdue ? { status: { in: ["ISSUED", "PARTIALLY_PAID"] }, dueDate: { lt: today } } : {},
          q.q ? { OR: [{ number: { contains: q.q, mode: "insensitive" } }, { student: { fullName: { contains: q.q, mode: "insensitive" } } }, { student: { studentNo: { contains: q.q, mode: "insensitive" } } }] } : {},
        ],
      };
      const total = await tx.invoice.count({ where });
      const rows = await tx.invoice.findMany({
        where, orderBy: [{ issueDate: "desc" }, { number: "desc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize,
        include: { student: { select: { id: true, studentNo: true, fullName: true, fullNameBn: true } } },
      });
      return serialize({ total, page: q.page, pageSize: q.pageSize, rows: rows.map((r) => ({ ...r, dueMinor: r.status === "VOID" ? 0n : r.subtotalMinor - r.discountMinor - r.paidMinor })) });
    });
  }

  async getInvoice(p: Principal, id: string) {
    return this.db.run(async (tx) => {
      const inv = await tx.invoice.findUnique({
        where: { id },
        include: {
          student: { select: { id: true, studentNo: true, fullName: true, fullNameBn: true, institutionId: true } },
          institution: { select: { id: true, name: true, nameBn: true, addressLine: true, phone: true, eiin: true } },
          academicYear: { select: { id: true, name: true } },
          enrollment: { select: { rollNo: true, class: { select: { name: true, nameBn: true } }, section: { select: { name: true } } } },
          items: {
            orderBy: { sortOrder: "asc" },
            include: {
              feeType: { select: { code: true, name: true, nameBn: true, category: true } },
              concessions: { orderBy: { requestedAt: "asc" } },
            },
          },
          allocations: { orderBy: { createdAt: "asc" }, include: { payment: { select: { id: true, number: true, method: true, receivedOn: true, status: true } } } },
        },
      });
      if (!inv) throw new AppException("NOT_FOUND", "Invoice not found.");
      await assertStudentFinance(tx, p, "finance.read", inv.student);
      return serialize({
        ...inv,
        dueMinor: inv.status === "VOID" ? 0n : inv.subtotalMinor - inv.discountMinor - inv.paidMinor,
        items: inv.items.map((i) => ({ ...i, outstandingMinor: outstanding(i) })),
        can: {
          void: inv.status !== "VOID" && inv.paidMinor === 0n && can(p, "invoice.manage", { institutionId: inv.institutionId }),
          requestConcession: inv.status !== "VOID" && can(p, "invoice.manage", { institutionId: inv.institutionId }),
          collect: inv.status !== "VOID" && inv.status !== "PAID" && can(p, "payment.record", { institutionId: inv.institutionId }),
        },
      });
    });
  }

  async voidInvoice(p: Principal, id: string, reason: string) {
    const tenantId = p.tenant!.tenantId;
    return this.db.run(async (tx) => {
      const inv = await tx.invoice.findUnique({ where: { id }, include: { student: { select: { id: true, institutionId: true } } } });
      if (!inv) throw new AppException("NOT_FOUND", "Invoice not found.");
      await assertStudentFinance(tx, p, "invoice.manage", inv.student);
      if (inv.status === "VOID") throw new AppException("CONFLICT", "This invoice is already void.");
      if (inv.paidMinor > 0n) throw new AppException("CONFLICT", "This invoice has payments. Reverse the payments before voiding it.");
      // Pending concessions on a void invoice are closed as rejected.
      const pending = await tx.concession.findMany({ where: { invoiceItem: { invoiceId: id }, status: "PENDING" }, select: { id: true, requestedById: true } });
      for (const c of pending) {
        if (c.requestedById === p.userId) continue; // SoD: requester can't decide; it simply stays moot on a void invoice
        await tx.concession.update({ where: { id: c.id }, data: { status: "REJECTED", decidedById: p.userId, decidedAt: new Date(), decisionNote: "Invoice voided" } });
      }
      const row = await tx.invoice.update({ where: { id }, data: { status: "VOID", voidReason: reason, voidedAt: new Date(), voidedById: p.userId } });
      await this.audit.inTenant(tx, { tenantId, action: "invoice.voided", targetType: "invoice", targetId: id, metadata: { number: inv.number, reason, subtotalMinor: inv.subtotalMinor.toString() } });
      return serialize(row);
    });
  }

  // ── Concessions (FR-063) ─────────────────────────────────────────────────────
  async requestConcession(p: Principal, input: z.infer<typeof concessionRequestSchema>) {
    const tenantId = p.tenant!.tenantId;
    return this.db.run(async (tx) => {
      const item = await tx.invoiceItem.findUnique({ where: { id: input.invoiceItemId }, include: { invoice: { include: { student: { select: { id: true, institutionId: true } } } } } });
      if (!item) throw new AppException("NOT_FOUND", "Invoice line not found.");
      await assertStudentFinance(tx, p, "invoice.manage", item.invoice.student);
      const pendingSum = (await tx.concession.aggregate({ where: { invoiceItemId: item.id, status: "PENDING" }, _sum: { amountMinor: true } }))._sum.amountMinor ?? 0n;
      if (input.amountMinor + pendingSum > outstanding(item)) {
        throw new AppException("VALIDATION_FAILED", "The concession (with other pending requests) is more than what is still due on this line.");
      }
      const row = await tx.concession.create({ data: { tenantId, invoiceItemId: item.id, type: input.type, amountMinor: input.amountMinor, reason: input.reason, requestedById: p.userId } });
      await this.audit.inTenant(tx, {
        tenantId, action: "concession.requested", targetType: "concession", targetId: row.id,
        metadata: { invoice: item.invoice.number, type: input.type, amountMinor: input.amountMinor.toString(), reason: input.reason },
      });
      return serialize(row);
    });
  }

  async listConcessions(p: Principal, status?: "PENDING" | "APPROVED" | "REJECTED") {
    return this.db.run(async (tx) => {
      const rows = await tx.concession.findMany({
        where: { status, invoiceItem: { invoice: invoiceScopeWhere(p, "finance.read") } },
        orderBy: { requestedAt: "desc" },
        take: 200,
        include: {
          invoiceItem: {
            select: {
              id: true, description: true, amountMinor: true, discountMinor: true, paidMinor: true,
              invoice: { select: { id: true, number: true, institutionId: true, status: true, student: { select: { id: true, studentNo: true, fullName: true, fullNameBn: true } } } },
            },
          },
        },
      });
      const userIds = [...new Set(rows.flatMap((r) => [r.requestedById, r.decidedById].filter((x): x is string => !!x)))];
      const users = await tx.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } });
      const name = new Map(users.map((u) => [u.id, u.fullName]));
      return serialize(
        rows.map((r) => ({
          ...r,
          requestedByName: name.get(r.requestedById) ?? null,
          decidedByName: r.decidedById ? (name.get(r.decidedById) ?? null) : null,
          canDecide: r.status === "PENDING" && r.requestedById !== p.userId && can(p, "concession.approve", { institutionId: r.invoiceItem.invoice.institutionId }),
        })),
      );
    });
  }

  async decideConcession(p: Principal, id: string, input: z.infer<typeof concessionDecisionSchema>) {
    const tenantId = p.tenant!.tenantId;
    return this.db.run(async (tx) => {
      const c = await tx.concession.findUnique({ where: { id }, include: { invoiceItem: { include: { invoice: { include: { student: { select: { id: true, institutionId: true } } } } } } } });
      if (!c) throw new AppException("NOT_FOUND", "Concession not found.");
      await assertStudentFinance(tx, p, "concession.approve", c.invoiceItem.invoice.student);
      if (c.requestedById === p.userId) throw new AppException("FORBIDDEN", "A concession must be approved by someone other than the person who requested it.");
      if (c.status !== "PENDING") throw new AppException("CONFLICT", "This concession has already been decided.");
      const row = await tx.concession.update({ where: { id }, data: { status: input.decision, decidedById: p.userId, decidedAt: new Date(), decisionNote: input.note } });
      await this.audit.inTenant(tx, {
        tenantId, action: input.decision === "APPROVED" ? "concession.approved" : "concession.rejected", targetType: "concession", targetId: id,
        metadata: { invoice: c.invoiceItem.invoice.number, amountMinor: c.amountMinor.toString(), note: input.note },
      });
      return serialize(row);
    });
  }
}
