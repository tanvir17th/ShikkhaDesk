import type { Permission, PlatformRoleKey, ScopeType } from "@shikkhadesk/shared";

export interface ScopedGrant {
  roleKey: string;
  scopeType: ScopeType;
  institutionId: string | null;
  campusId: string | null;
  permissions: ReadonlySet<Permission>;
}

/**
 * The authenticated caller, rebuilt from the database on EVERY request (never from
 * token claims alone), so suspension or role removal takes effect immediately.
 */
export interface Principal {
  userId: string;
  sessionId: string;
  platformRoles: readonly PlatformRoleKey[];
  platformPermissions: ReadonlySet<Permission>;
  /** Present only after an explicit, membership-verified tenant selection (FR-006). */
  tenant: {
    tenantId: string;
    membershipId: string;
    grants: readonly ScopedGrant[];
  } | null;
}

export interface ResourceScope {
  institutionId?: string | null;
  campusId?: string | null;
}
