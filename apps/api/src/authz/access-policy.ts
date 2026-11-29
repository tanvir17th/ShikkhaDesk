import type { Permission } from "@shikkhadesk/shared";
import type { Principal, ResourceScope, ScopedGrant } from "./principal.js";

/**
 * RBAC + scoped ABAC (SRS §3, FR-004/005). Pure and synchronous so it can be unit-tested
 * exhaustively. Effective permissions are the UNION of all grants whose scope covers
 * the resource:
 *   TENANT      → everything in the tenant
 *   INSTITUTION → that institution and all of its campuses
 *   CAMPUS      → that campus only
 */
export function grantCovers(grant: ScopedGrant, target: ResourceScope): boolean {
  switch (grant.scopeType) {
    case "TENANT":
      return true;
    case "INSTITUTION":
      return !!target.institutionId && grant.institutionId === target.institutionId;
    case "CAMPUS":
      return !!target.campusId && grant.campusId === target.campusId;
  }
}

export function can(principal: Principal, permission: Permission, target?: ResourceScope): boolean {
  if (permission.startsWith("platform.")) return principal.platformPermissions.has(permission);
  if (!principal.tenant) return false;
  const holding = principal.tenant.grants.filter((g) => g.permissions.has(permission));
  if (!target) return holding.length > 0; // collection routes: handler narrows results by scope
  return holding.some((g) => grantCovers(g, target));
}

/** Scope filter for collection queries: null = tenant-wide (no filter). */
export function visibleScope(principal: Principal, permission: Permission) {
  const grants = principal.tenant?.grants.filter((g) => g.permissions.has(permission)) ?? [];
  if (grants.some((g) => g.scopeType === "TENANT")) return null;
  return {
    institutionIds: grants.filter((g) => g.scopeType === "INSTITUTION").map((g) => g.institutionId!),
    campusIds: grants.filter((g) => g.scopeType === "CAMPUS").map((g) => g.campusId!),
  };
}

/**
 * Privilege-escalation guard: a caller may grant a role at a scope only if they
 * themselves hold every permission of that role at (or above) that scope.
 */
export function canDelegate(principal: Principal, rolePermissions: Iterable<Permission>, target: ResourceScope): boolean {
  for (const p of rolePermissions) if (!can(principal, p, target)) return false;
  return true;
}
