import { z } from "zod";

/** Calendar date (no time, no zone) as ISO `YYYY-MM-DD`. Institution-local per BR-013. */
export const isoDate = z.iso.date();

export const trimmed = (max: number) => z.string().trim().min(1).max(max);
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

/**
 * Schema for a PATCH body. NEVER use `.partial()` for this: Zod 4 still fills in `.default()`
 * values for absent keys, so `{ phone }` would also reset every defaulted column.
 */
export function patchOf<T extends z.ZodObject>(schema: T): ReturnType<T["partial"]> {
  const shape = Object.fromEntries(
    Object.entries(schema.shape).map(([k, f]) => {
      let field = f as z.ZodType;
      while (field instanceof z.ZodDefault || field instanceof z.ZodPrefault) field = field.unwrap() as z.ZodType;
      return [k, field.optional()];
    }),
  );
  return z.object(shape) as unknown as ReturnType<T["partial"]>;
}

export const codeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9_-]{0,31}$/, "Use 1–32 letters, digits, - or _");

export const bdMobileSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, "").replace(/^\+?880/, "0"))
  .refine((v) => /^01[3-9]\d{8}$/.test(v), "Use an 11-digit Bangladeshi mobile number, e.g. 01712345678");

export const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(100).optional(),
  sort: z.string().trim().max(40).optional(),
});

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
