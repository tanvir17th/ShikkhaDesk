import type { Permission } from "@shikkhadesk/shared";
import type { Principal } from "../authz/principal.js";
import { taughtSectionIds } from "../authz/access-policy.js";
import { assertCan, institutionCampusFilter } from "../authz/scope.js";
import { AppException } from "../common/app-exception.js";
import type { AppTx } from "../database/prisma.factory.js";
import type { Prisma } from "../generated/prisma/client.js";

/**
 * Students belong to an institution and (when enrolled) sit in a section on a campus.
 * Institution-scoped staff see their institution's students; campus-scoped staff see
 * students currently enrolled on their campus.
 */
export function studentScopeWhere(p: Principal, permission: Permission): Prisma.StudentWhereInput {
  const scope = institutionCampusFilter(p, permission);
  if (!scope) return {};
  const taught = taughtSectionIds(p, permission);
  return {
    OR: [
      { institutionId: { in: scope.institutionIds } },
      { enrollments: { some: { status: "ACTIVE", section: { campusId: { in: scope.campusIds } } } } },
      ...(taught.length ? [{ enrollments: { some: { status: "ACTIVE" as const, sectionId: { in: taught } } } }] : []),
    ],
  };
}

export async function loadStudentFor(tx: AppTx, p: Principal, studentId: string, permission: Permission) {
  const s = await tx.student.findUnique({
    where: { id: studentId },
    include: { enrollments: { where: { status: "ACTIVE" }, select: { sectionId: true, section: { select: { campusId: true } } } } },
  });
  if (!s) throw new AppException("NOT_FOUND", "Student not found.");
  const campusId = s.enrollments[0]?.section.campusId ?? null;
  try {
    assertCan(p, permission, { institutionId: s.institutionId, campusId, sectionId: s.enrollments[0]?.sectionId ?? null });
  } catch {
    // Out-of-scope students are indistinguishable from non-existent ones.
    throw new AppException("NOT_FOUND", "Student not found.");
  }
  return s;
}

/** Sensitive identifiers are only returned to people who can manage students (FR-026). */
export function redactSensitive<T extends Record<string, unknown>>(row: T, canSeeSensitive: boolean): T {
  if (canSeeSensitive) return row;
  const { birthRegNo: _b, nid: _n, ...rest } = row as Record<string, unknown>;
  return rest as T;
}
