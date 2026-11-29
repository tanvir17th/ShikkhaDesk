/**
 * Enum values shared by DB (Prisma enums mirror these), API and clients.
 * Declared as const tuples so they work for Zod, TS unions and runtime checks.
 */
export const TENANT_STATUS = ["TRIAL", "ACTIVE", "GRACE", "SUSPENDED", "ARCHIVED"] as const;
export type TenantStatus = (typeof TENANT_STATUS)[number];

export const USER_STATUS = ["ACTIVE", "SUSPENDED", "DEACTIVATED"] as const;
export type UserStatus = (typeof USER_STATUS)[number];

export const MEMBERSHIP_STATUS = ["INVITED", "ACTIVE", "SUSPENDED", "REVOKED"] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUS)[number];

export const SUBSCRIPTION_STATUS = ["TRIALING", "ACTIVE", "PAST_DUE", "GRACE", "CANCELED", "EXPIRED"] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUS)[number];

export const SAAS_INVOICE_STATUS = ["DRAFT", "OPEN", "PAID", "VOID", "UNCOLLECTIBLE"] as const;
export type SaasInvoiceStatus = (typeof SAAS_INVOICE_STATUS)[number];

/** Where a role assignment applies (scoped ABAC, SRS §3). */
export const SCOPE_TYPE = ["TENANT", "INSTITUTION", "CAMPUS"] as const;
export type ScopeType = (typeof SCOPE_TYPE)[number];

export const ENTITLEMENT_SOURCE = ["PLAN", "OVERRIDE"] as const;
export type EntitlementSource = (typeof ENTITLEMENT_SOURCE)[number];
