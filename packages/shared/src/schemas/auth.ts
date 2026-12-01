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

/** Staff may sign in with EMPLOYEE-ID@school-subdomain. No dot after the @, so never an e-mail. */
export const EMPLOYEE_LOGIN = /^([A-Z0-9-]{2,20})@([a-z0-9-]{3,32})$/;
const employeeLogin = z.string().trim().max(60).transform((v) => { const [no = "", slug = ""] = v.split("@"); return `${no.toUpperCase()}@${slug.toLowerCase()}`; }).pipe(z.string().regex(EMPLOYEE_LOGIN));
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1).max(128), newPassword: passwordSchema });

export const loginSchema = z.object({
  identifier: z.union([employeeLogin, identifierSchema], { error: "Enter your email, mobile number or employee ID (EMP-00012@school)" }),
  password: z.string().min(1).max(128),
  /** Optional: tenant resolved from the subdomain. Verified against membership — never trusted. */
  tenantSlug: z.string().trim().toLowerCase().max(63).optional(),
});
export type LoginInput = z.infer<typeof loginSchema>;

// ── Students: Student ID + password, never an e-mail or mobile (FR-001, FR-025) ──
export const studentIdSchema = z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,24}$/, "Enter your Student ID, e.g. STU-2026-00001");
/** Tenant slug. Needed only when the same Student ID exists at more than one school. */
const schoolCode = z.preprocess((v) => (typeof v === "string" && !v.trim() ? undefined : v), z.string().trim().toLowerCase().regex(/^[a-z0-9-]{3,63}$/, "Enter the school code, e.g. dhaka-ideal").optional());
export const studentLoginSchema = z.object({ studentId: studentIdSchema, school: schoolCode, password: z.string().min(1).max(128) });
export type StudentLoginInput = z.infer<typeof studentLoginSchema>;
export const studentIdentity = { fullName: z.string().trim().min(2, "Enter your full name").max(120), studentId: studentIdSchema, password: passwordSchema };
export const studentActivateSchema = z.object({ ...studentIdentity, school: schoolCode });
export type StudentActivateInput = z.infer<typeof studentActivateSchema>;
export const studentPasswordResetSchema = z.object({ password: passwordSchema, mustChangePasswordOnNextLogin: z.boolean().default(true) });

/** Comparison form of a person's name: trimmed, case-insensitive, single spaces, one Unicode form. */
export const normalizeName = (v: string) => v.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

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
