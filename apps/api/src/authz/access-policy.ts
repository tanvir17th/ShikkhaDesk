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

/**
 * Assignment-bound access (FR-033 / FR-040): a TEACHER grant reaches student data only through
 * the sections the person CURRENTLY teaches. Enforced here, centrally, so a call site that does
 * not say which section it is about is denied rather than widened to the whole campus.
 */
const ASSIGNMENT_BOUND_ROLES = new Set(["TEACHER"]);
const ASSIGNMENT_BOUND_PERMISSIONS = new Set<Permission>(["student.read", "attendance.read", "exam.read"]);
const isBound = (g: ScopedGrant, permission: Permission) => ASSIGNMENT_BOUND_ROLES.has(g.roleKey) && ASSIGNMENT_BOUND_PERMISSIONS.has(permission);

/** Sections the caller reaches for `permission` purely through teaching assignments. */
export function taughtSectionIds(p: Principal, permission: Permission): string[] {
  if (!p.tenant?.grants.some((g) => isBound(g, permission) && g.permissions.has(permission))) return [];
  return [...new Set((p.tenant.teaching ?? []).map((t) => t.sectionId))];
}

/** Does the caller hold `permission` ONLY through assignments (a "pure" teacher)? */
export function onlyAssignmentBound(p: Principal, permission: Permission): boolean {
  const holding = p.tenant?.grants.filter((g) => g.permissions.has(permission)) ?? [];
  return holding.length > 0 && holding.every((g) => isBound(g, permission));
}

export function can(principal: Principal, permission: Permission, target?: ResourceScope): boolean {
  if (permission.startsWith("platform.")) return principal.platformPermissions.has(permission);
  if (!principal.tenant) return false;
  const holding = principal.tenant.grants.filter((g) => g.permissions.has(permission));
  if (!target) return holding.length > 0; // collection routes: handler narrows results by scope
  return holding.some((g) =>
    grantCovers(g, target) && (!isBound(g, permission) || (!!target.sectionId && (principal.tenant!.teaching ?? []).some((t) => t.sectionId === target.sectionId))));
}

/** Scope filter for collection queries: null = tenant-wide (no filter). */
export function visibleScope(principal: Principal, permission: Permission) {
  const grants = principal.tenant?.grants.filter((g) => g.permissions.has(permission) && !isBound(g, permission)) ?? [];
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
