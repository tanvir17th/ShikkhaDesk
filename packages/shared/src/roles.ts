import type { ScopeType } from "./enums.ts";

/**
 * Platform roles are held by ShikkhaDesk staff and live OUTSIDE any tenant.
 * They never grant tenant data access by themselves (SRS §3: "A role name alone
 * MUST NOT grant platform-wide access"); support access is a separate,
 * time-bound workflow (FR-088).
 */
export const PLATFORM_ROLES = ["SAAS_SUPER_ADMIN", "SAAS_SUPPORT_OPERATOR"] as const;
export type PlatformRoleKey = (typeof PLATFORM_ROLES)[number];

/** System role templates copied into every tenant on creation. */
export const TENANT_ROLES = [
  "TENANT_OWNER",
  "INSTITUTION_ADMIN",
  "CAMPUS_ADMIN",
  "ACADEMIC_COORDINATOR",
  "TEACHER",
  "ACCOUNTANT",
  "ADMISSION_OFFICER",
  "STUDENT",
  "GUARDIAN",
] as const;
export type TenantRoleKey = (typeof TENANT_ROLES)[number];

export type RoleKey = PlatformRoleKey | TenantRoleKey;

export interface RoleTemplate {
  name: { en: string; bn: string };
  /** Scopes this role may be assigned at. */
  allowedScopes: readonly ScopeType[];
}

export const TENANT_ROLE_TEMPLATES: Record<TenantRoleKey, RoleTemplate> = {
  TENANT_OWNER: { name: { en: "Tenant owner", bn: "টেন্যান্ট মালিক" }, allowedScopes: ["TENANT"] },
  INSTITUTION_ADMIN: { name: { en: "Institution admin", bn: "প্রতিষ্ঠান প্রশাসক" }, allowedScopes: ["TENANT", "INSTITUTION"] },
  CAMPUS_ADMIN: { name: { en: "Campus admin", bn: "ক্যাম্পাস প্রশাসক" }, allowedScopes: ["CAMPUS"] },
  ACADEMIC_COORDINATOR: { name: { en: "Academic coordinator", bn: "একাডেমিক সমন্বয়ক" }, allowedScopes: ["TENANT", "INSTITUTION", "CAMPUS"] },
  TEACHER: { name: { en: "Teacher", bn: "শিক্ষক" }, allowedScopes: ["INSTITUTION", "CAMPUS"] },
  ACCOUNTANT: { name: { en: "Accountant", bn: "হিসাবরক্ষক" }, allowedScopes: ["TENANT", "INSTITUTION", "CAMPUS"] },
  ADMISSION_OFFICER: { name: { en: "Admission officer", bn: "ভর্তি কর্মকর্তা" }, allowedScopes: ["INSTITUTION", "CAMPUS"] },
  STUDENT: { name: { en: "Student", bn: "শিক্ষার্থী" }, allowedScopes: ["INSTITUTION", "CAMPUS"] },
  GUARDIAN: { name: { en: "Guardian", bn: "অভিভাবক" }, allowedScopes: ["INSTITUTION", "CAMPUS"] },
};
