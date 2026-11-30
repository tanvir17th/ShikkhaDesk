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
  /** An administrator set this password: only changing it (and signing out) is allowed. */
  mustChangePassword?: boolean;
  platformRoles: readonly PlatformRoleKey[];
  platformPermissions: ReadonlySet<Permission>;
  /** Present only after an explicit, membership-verified tenant selection (FR-006). */
  tenant: {
    tenantId: string;
    membershipId: string;
    grants: readonly ScopedGrant[];
    /** Current teaching assignments (loaded only for TEACHER grants). Absent = teaches nothing. */
    teaching?: readonly TeachingAssignmentRef[];
  } | null;
}

export interface TeachingAssignmentRef {
  sectionId: string;
  /** null for a class teacher (all subjects of the section). */
  subjectId: string | null;
  role: "CLASS_TEACHER" | "SUBJECT_TEACHER";
}

export interface ResourceScope {
  institutionId?: string | null;
  campusId?: string | null;
  /** Required for student-data permissions held through an assignment-bound role (TEACHER). */
  sectionId?: string | null;
}
