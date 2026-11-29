import type { Permission } from "@shikkhadesk/shared";
import type { AppTx } from "../database/prisma.factory.js";
import { visibleScope } from "./access-policy.js";
import type { Principal } from "./principal.js";

/**
 * Institutions the caller can see for `permission`: null = all (tenant-wide grant);
 * campus-scoped grants contribute their campus's institution.
 */
export async function visibleInstitutionIds(tx: AppTx, p: Principal, permission: Permission): Promise<string[] | null> {
  const scope = visibleScope(p, permission);
  if (!scope) return null;
  const viaCampus = scope.campusIds.length
    ? (await tx.campus.findMany({ where: { id: { in: scope.campusIds } }, select: { institutionId: true } })).map((c) => c.institutionId)
    : [];
  return [...new Set([...scope.institutionIds, ...viaCampus])];
}
