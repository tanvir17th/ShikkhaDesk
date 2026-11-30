import { z } from "zod";
import { MEMBERSHIP_STATUS } from "../enums.ts";
import { identifierSchema, roleAssignmentSchema } from "./auth.ts";

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$/, "3–32 lowercase letters, digits or inner hyphens")
  .refine((s) => !RESERVED_SLUGS.has(s), "This name is reserved");

export const RESERVED_SLUGS = new Set(["www", "app", "api", "admin", "platform", "status", "help", "docs", "mail", "static", "cdn", "auth"]);

export const inviteMemberSchema = z.object({
  identifier: identifierSchema,
  fullName: z.string().trim().min(2).max(120),
  roles: z.array(roleAssignmentSchema).min(1).max(10),
});
export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;

export const updateMembershipStatusSchema = z.object({
  status: z.enum(MEMBERSHIP_STATUS).exclude(["INVITED"]),
  reason: z.string().trim().min(5).max(500),
});

export const createTenantSchema = z.object({
  name: z.string().trim().min(2).max(160),
  slug: slugSchema,
  planCode: z.string().trim().min(2).max(40),
  timezone: z.string().default("Asia/Dhaka"),
  defaultLocale: z.enum(["en", "bn"]).default("bn"),
  owner: z.object({
    identifier: identifierSchema,
    fullName: z.string().trim().min(2).max(120),
    /** New owner accounts only: generate a one-time temporary password (shown once) and activate. */
    issueTemporaryPassword: z.boolean().default(false),
  }),
  /** Optional first institution + campus, created in the same transaction (FR-010 wizard). */
  institution: z
    .object({
      code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,32}$/, "2–32 letters, digits or hyphens"),
      name: z.string().trim().min(2).max(160),
      nameBn: z.string().trim().max(160).optional().nullable(),
      type: z.enum(["SCHOOL", "COLLEGE", "SCHOOL_AND_COLLEGE", "MADRASA", "OTHER"]).default("SCHOOL"),
      eiin: z.string().trim().regex(/^\d{6}$/, "EIIN is 6 digits").optional().nullable(),
      campus: z.object({
        code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,32}$/, "2–32 letters, digits or hyphens"),
        name: z.string().trim().min(2).max(120),
        address: z.string().trim().max(300).optional().nullable(),
      }),
    })
    .optional(),
});
export type CreateTenantInput = z.infer<typeof createTenantSchema>;

/** Plan entitlements (FR-011/014). Stored as JSON on the plan; materialised per subscription. */
export const entitlementsSchema = z.object({
  maxStudents: z.number().int().positive().nullable(),
  maxCampuses: z.number().int().positive().nullable(),
  features: z.array(z.string()).default([]),
});
export type Entitlements = z.infer<typeof entitlementsSchema>;

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
