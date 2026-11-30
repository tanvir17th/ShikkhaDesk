import { z } from "zod";

/**
 * Money is ALWAYS integer minor units (paisa) — BigInt in code, BIGINT in PostgreSQL and a
 * decimal STRING in JSON (so no JavaScript float ever touches an amount). SRS 7.2.
 */
export const MINOR_PER_MAJOR = 100n;

/** JSON field: a non-negative integer count of paisa, as a string ("125050" = ৳1,250.50). */
export const minorSchema = z
  .union([z.string(), z.bigint()])
  .transform((v, ctx) => {
    const s = typeof v === "bigint" ? v.toString() : v.trim();
    if (!/^\d{1,15}$/.test(s)) {
      ctx.addIssue({ code: "custom", message: "Amount must be a whole number of paisa" });
      return z.NEVER;
    }
    return BigInt(s);
  });
export const positiveMinorSchema = minorSchema.refine((v) => v > 0n, "Amount must be greater than zero");

/** Parses user-typed taka ("1,250.5", "৳ 300", "১২৫০") into paisa without floats. */
export function parseMoneyToMinor(input: string): bigint | null {
  const bnDigits = "০১২৩৪৫৬৭৮৯";
  const s = input
    .trim()
    .replace(/[০-৯]/g, (d) => String(bnDigits.indexOf(d)))
    .replace(/[৳,\s]/g, "")
    .replace(/^tk\.?/i, "");
  const m = /^(\d{1,13})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  return BigInt(m[1]!) * MINOR_PER_MAJOR + BigInt((m[2] ?? "").padEnd(2, "0"));
}

/** Plain "1250.50" (for inputs) — formatting for display lives in @shikkhadesk/locale. */
export function minorToDecimalString(minor: bigint | string): string {
  const v = BigInt(minor);
  const neg = v < 0n;
  const a = neg ? -v : v;
  return `${neg ? "-" : ""}${a / MINOR_PER_MAJOR}.${(a % MINOR_PER_MAJOR).toString().padStart(2, "0")}`;
}

export const sumMinor = (xs: Iterable<bigint>) => {
  let s = 0n;
  for (const x of xs) s += x;
  return s;
};

export interface AllocatableItem {
  id: string;
  /** Still owed on this item (net of discounts and earlier payments). */
  outstanding: bigint;
  dueDate: string;
  createdAt: string;
}

/**
 * FR-065: default allocation — oldest due first, then oldest created; partial on the last
 * item; anything left over stays on the payment as unallocated credit.
 */
export function allocateFifo(amount: bigint, items: AllocatableItem[]) {
  const sorted = [...items].filter((i) => i.outstanding > 0n).sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  let left = amount;
  const allocations: { itemId: string; amount: bigint }[] = [];
  for (const i of sorted) {
    if (left <= 0n) break;
    const take = i.outstanding < left ? i.outstanding : left;
    allocations.push({ itemId: i.id, amount: take });
    left -= take;
  }
  return { allocations, unallocated: left };
}
