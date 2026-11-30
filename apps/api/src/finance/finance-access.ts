import type { Permission } from "@shikkhadesk/shared";
import { can } from "../authz/access-policy.js";
import type { Principal } from "../authz/principal.js";
import { AppException } from "../common/app-exception.js";
import type { AppTx } from "../database/prisma.factory.js";
import type { Prisma } from "../generated/prisma/client.js";
import { studentScopeWhere } from "../students/student-access.js";

/** Finance rows inherit the student's scope (institution, or campus of the active enrollment). */
export const invoiceScopeWhere = (p: Principal, perm: Permission): Prisma.InvoiceWhereInput => {
  const w = studentScopeWhere(p, perm);
  return Object.keys(w).length ? { student: w } : {};
};
export const paymentScopeWhere = (p: Principal, perm: Permission): Prisma.PaymentWhereInput => {
  const w = studentScopeWhere(p, perm);
  return Object.keys(w).length ? { student: w } : {};
};

/** Campus of the student's active enrollment (null when not enrolled). */
export async function studentCampus(tx: AppTx, studentId: string) {
  const e = await tx.enrollment.findFirst({ where: { studentId, status: "ACTIVE" }, select: { section: { select: { campusId: true } } } });
  return e?.section.campusId ?? null;
}

/** Throws NOT_FOUND (not FORBIDDEN) so out-of-scope records are indistinguishable from missing ones. */
export async function assertStudentFinance(tx: AppTx, p: Principal, perm: Permission, student: { id: string; institutionId: string }) {
  const campusId = await studentCampus(tx, student.id);
  if (!can(p, perm, { institutionId: student.institutionId, campusId })) throw new AppException("NOT_FOUND", "Record not found.");
  return { institutionId: student.institutionId, campusId };
}

export const formatDocNo = (prefix: string, year: number, n: number) => `${prefix}-${year}-${String(n).padStart(6, "0")}`;
