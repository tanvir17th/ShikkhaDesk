import { z } from "zod";
import { BD_MOBILE, identifierSchema, studentIdentity, passwordSchema } from "./auth.ts";

// ── Bangladesh phone numbers (FR-072) ─────────────────────────────────────────────
/**
 * Any common way of writing a Bangladeshi mobile → E.164 (+8801XXXXXXXXX), or null.
 * Accepts 01XXXXXXXXX, 1XXXXXXXXX, 8801…, +8801…, 008801…, with spaces, dashes, dots
 * or brackets. Operator prefixes 013–019 only (no landlines, which can't receive SMS).
 */
export function normalizeBdPhone(input: string | null | undefined): string | null {
  if (!input) return null;
  let d = input.trim().replace(/[\s\-().]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("880")) d = d.slice(3);
  if (/^1[3-9]\d{8}$/.test(d)) d = `0${d}`;
  return BD_MOBILE.test(d) ? `+88${d}` : null;
}

/** +8801711000101 → 01711000101 (the local form used as a login identifier). */
export const bdLocalPhone = (e164: string) => (e164.startsWith("+880") ? `0${e164.slice(4)}` : e164);

// ── Portal invitations (FR-003, FR-029, FR-030) ──────────────────────────────────
export const INVITATION_KINDS = ["STUDENT", "GUARDIAN"] as const;
export const INVITATION_TTL_DAYS = 7;
export const createInvitationSchema = z.object({
  /** Also e-mail the link (when the record has an e-mail address). */
  sendEmail: z.boolean().default(false),
  expiresInDays: z.number().int().min(1).max(30).default(INVITATION_TTL_DAYS),
});
/** 32 random bytes, base64url. */
export const invitationTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/, "Invalid invitation link");
export const acceptInvitationSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("register"), fullName: z.string().trim().min(2).max(120), identifier: identifierSchema, password: passwordSchema }),
  /** STUDENT invitations only: name + Student ID are checked against the invited record. */
  z.object({ mode: z.literal("student"), ...studentIdentity }),
  z.object({ mode: z.literal("signin"), identifier: identifierSchema, password: z.string().min(1).max(128) }),
]);
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;

// ── Portal online payment (FR-069) ───────────────────────────────────────────────
export const portalPaySchema = z.object({
  idempotencyKey: z.uuid(),
  invoiceId: z.uuid(),
  /** Omit to pay everything still due on the invoice. */
  amountMinor: z.coerce.bigint().positive().optional(),
  provider: z.enum(["sandbox"]).default("sandbox"),
});

// ── Push devices (FR-072) ────────────────────────────────────────────────────────
export const PUSH_PLATFORMS = ["WEB", "ANDROID", "IOS"] as const;
export const registerPushDeviceSchema = z.object({
  platform: z.enum(PUSH_PLATFORMS),
  token: z.string().trim().min(16).max(512),
  label: z.string().trim().max(80).optional(),
});
