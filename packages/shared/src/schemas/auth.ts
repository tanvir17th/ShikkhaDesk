import { z } from "zod";
import { MEMBERSHIP_STATUS, SCOPE_TYPE } from "../enums.ts";
import { TENANT_ROLES } from "../roles.ts";

/** Bangladeshi mobile in local format; international formats can be added per country. */
export const BD_MOBILE = /^01[3-9]\d{8}$/;

/** Login identifier: email or BD mobile (Appendix C open decision → both supported). */
export const identifierSchema = z
  .string()
  .trim()
  .min(3)
  .max(254)
  .transform((v) => (v.includes("@") ? v.toLowerCase() : v.replace(/[\s-]/g, "")))
  .refine((v) => z.email().safeParse(v).success || BD_MOBILE.test(v), "Enter an email address or an 11-digit mobile number");

/** NIST 800-63B style: length over composition rules; upper bound protects the hasher. */
export const passwordSchema = z
  .string()
  .min(10, "Use at least 10 characters")
  .max(128, "Use at most 128 characters");

export const loginSchema = z.object({
  identifier: identifierSchema,
  password: z.string().min(1).max(128),
  /** Optional: tenant resolved from the subdomain. Verified against membership — never trusted. */
  tenantSlug: z.string().trim().toLowerCase().max(63).optional(),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const switchTenantSchema = z.object({ tenantId: z.uuid() });
export type SwitchTenantInput = z.infer<typeof switchTenantSchema>;

export const refreshSchema = z.object({ refreshToken: z.string().min(32).max(512) });
export type RefreshInput = z.infer<typeof refreshSchema>;

export const passwordResetRequestSchema = z.object({ identifier: identifierSchema });
export const passwordResetConfirmSchema = z.object({
  token: z.string().min(32).max(512),
  newPassword: passwordSchema,
});

export const roleAssignmentSchema = z.object({
  roleKey: z.enum(TENANT_ROLES),
  scopeType: z.enum(SCOPE_TYPE),
  institutionId: z.uuid().nullish(),
  campusId: z.uuid().nullish(),
});

export interface MembershipSummary {
  membershipId: string;
  tenantId: string;
  tenantSlug: string;
  tenantName: string;
  status: (typeof MEMBERSHIP_STATUS)[number];
  roles: z.infer<typeof roleAssignmentSchema>[];
}

export interface SessionResponse {
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  refreshTokenExpiresAt: string;
  user: { id: string; fullName: string; email: string | null; phone: string | null };
  /** Null until a tenant is selected (multi-membership users must choose, FR-006). */
  activeTenantId: string | null;
  memberships: MembershipSummary[];
  platformRoles: string[];
}
