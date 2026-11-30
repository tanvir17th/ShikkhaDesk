import { z } from "zod";
import { SAAS_INVOICE_STATUS, SUBSCRIPTION_STATUS, TENANT_STATUS, type TenantStatus } from "../enums.ts";
import { isoDate, patchOf } from "./common.ts";
import { entitlementsSchema } from "./tenancy.ts";

/**
 * SaaS platform console (SRS 5.2, FR-010 – FR-016, FR-088). Control-plane contracts only:
 * SaaS billing is completely separate from institution → student fees (BR-008).
 */

// ── Tenant lifecycle (FR-010) ─────────────────────────────────────────────────────
/** Allowed lifecycle moves. ARCHIVED is final; everything else can be suspended or archived. */
export const TENANT_TRANSITIONS: Record<TenantStatus, readonly TenantStatus[]> = {
  TRIAL: ["ACTIVE", "SUSPENDED", "ARCHIVED"],
  ACTIVE: ["GRACE", "SUSPENDED", "ARCHIVED"],
  GRACE: ["ACTIVE", "SUSPENDED", "ARCHIVED"],
  SUSPENDED: ["ACTIVE", "ARCHIVED"],
  ARCHIVED: [],
};
export const tenantListQuerySchema = z.object({
  search: z.string().trim().max(80).optional(),
  status: z.enum(TENANT_STATUS).optional(),
});
export const tenantStatusChangeSchema = z.object({ status: z.enum(TENANT_STATUS), reason: z.string().trim().min(5).max(500) });

// ── Plans & entitlements (FR-011, FR-014) ─────────────────────────────────────────
/** Modules a plan can switch on (`feature.<key>` entitlements). */
export const PLATFORM_FEATURES = ["attendance", "exams", "fees", "timetable", "admissions", "portals", "reports", "exports", "sms", "push", "api", "sso"] as const;
export const PLAN_CURRENCIES = ["BDT", "USD"] as const;
const minor = z.union([z.string(), z.number(), z.bigint()]).transform((v, ctx) => {
  try {
    const b = BigInt(v);
    if (b < 0n) throw new Error();
    return b;
  } catch {
    ctx.addIssue({ code: "custom", message: "Enter an amount in minor units (paisa / cents)" });
    return z.NEVER;
  }
});
export const planSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{2,40}$/, "2–40 capital letters, digits or _"),
  name: z.string().trim().min(2).max(120),
  priceMinor: minor,
  currency: z.enum(PLAN_CURRENCIES).default("BDT"),
  billingInterval: z.enum(["MONTHLY", "YEARLY"]).default("YEARLY"),
  entitlements: entitlementsSchema.extend({ features: z.array(z.enum(PLATFORM_FEATURES)).default([]) }),
  isActive: z.boolean().default(true),
});
export type PlanInput = z.infer<typeof planSchema>;
export const planUpdateSchema = patchOf(planSchema.omit({ code: true })).refine((v) => Object.keys(v).length > 0, "Nothing to update");

// ── Subscriptions (FR-012, FR-013, FR-015) ───────────────────────────────────────
export const subscriptionUpdateSchema = z
  .object({
    planCode: z.string().trim().min(2).max(40).optional(),
    status: z.enum(SUBSCRIPTION_STATUS).optional(),
    currentPeriodEnd: isoDate.optional(),
    trialEndsAt: isoDate.nullable().optional(),
    graceEndsAt: isoDate.nullable().optional(),
    reason: z.string().trim().min(5).max(500),
  })
  .refine((v) => Object.keys(v).some((k) => k !== "reason"), "Nothing to update");

// ── SaaS invoices (FR-016, BR-008) ───────────────────────────────────────────────
export const saasInvoiceCreateSchema = z
  .object({
    subscriptionId: z.uuid(),
    periodStart: isoDate,
    periodEnd: isoDate,
    /** Defaults to the plan price. */
    subtotalMinor: minor.optional(),
    taxMinor: minor.default(0n),
    dueDate: isoDate,
    issue: z.boolean().default(true),
  })
  .refine((v) => v.periodEnd > v.periodStart, { path: ["periodEnd"], message: "Period ends before it starts" });
export const saasInvoiceActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("issue") }),
  z.object({ action: z.literal("pay"), providerRef: z.string().trim().min(2).max(120), paidOn: isoDate.optional() }),
  z.object({ action: z.literal("void"), reason: z.string().trim().min(5).max(500) }),
  z.object({ action: z.literal("uncollectible"), reason: z.string().trim().min(5).max(500) }),
]);
export const saasInvoiceListQuerySchema = z.object({ status: z.enum(SAAS_INVOICE_STATUS).optional(), tenantId: z.uuid().optional() });

// ── Controlled support access (FR-088) ───────────────────────────────────────────
export const SUPPORT_MAX_MINUTES = 480;
export const supportRequestSchema = z.object({
  tenantId: z.uuid(),
  reason: z.string().trim().min(10, "Explain why access is needed (10+ characters)").max(500),
  durationMinutes: z.number().int().min(15).max(SUPPORT_MAX_MINUTES).default(60),
});
export const supportDecisionSchema = z.object({ reason: z.string().trim().min(5).max(500).optional() });

// ── Audit log (FR-084/085 platform view) ─────────────────────────────────────────
export const platformAuditQuerySchema = z.object({
  scope: z.enum(["platform", "all"]).default("all"),
  tenantId: z.uuid().optional(),
  action: z.string().trim().max(80).optional(),
  actorType: z.enum(["USER", "PLATFORM_USER", "SYSTEM"]).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(10).max(100).default(50),
});
