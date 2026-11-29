import type { Permission } from "@shikkhadesk/shared";
import { AppException } from "../common/app-exception.js";
import { can, visibleScope } from "./access-policy.js";
import type { Principal, ResourceScope } from "./principal.js";

/** Throws FORBIDDEN unless the permission covers the resource scope (scoped ABAC). */
export function assertCan(principal: Principal, permission: Permission, target: ResourceScope) {
  if (!can(principal, permission, target)) throw new AppException("FORBIDDEN", "You don’t have access to this record.");
}

/**
 * Prisma `where` fragment for collections of things owned by an institution and placed
 * on a campus. `null` = tenant-wide (no filter).
 */
export function institutionCampusFilter(principal: Principal, permission: Permission) {
  const scope = visibleScope(principal, permission);
  if (!scope) return null;
  return { institutionIds: scope.institutionIds, campusIds: scope.campusIds };
}
