import { z } from "zod";
import { bdMobileSchema, codeSchema, isoDate, optionalText, trimmed, patchOf } from "./common.ts";

export const INSTITUTION_TYPE = ["SCHOOL", "COLLEGE", "SCHOOL_AND_COLLEGE", "MADRASA", "OTHER"] as const;

/** FR-017 */
export const institutionProfileSchema = z.object({
  name: trimmed(160),
  nameBn: optionalText(160),
  type: z.enum(INSTITUTION_TYPE),
  eiin: optionalText(12).refine((v) => !v || /^\d{5,12}$/.test(v), "EIIN is numeric"),
  phone: bdMobileSchema.optional().nullable(),
  email: z.email().optional().nullable(),
  website: z.url().optional().nullable(),
  addressLine: optionalText(300),
  district: optionalText(60),
  timezone: z.string().trim().min(3).max(64).default("Asia/Dhaka"),
  logoFileId: z.uuid().optional().nullable(),
});
export type InstitutionProfileInput = z.infer<typeof institutionProfileSchema>;

/** FR-018 */
export const campusSchema = z.object({
  institutionId: z.uuid(),
  code: codeSchema,
  name: trimmed(160),
  address: optionalText(400),
  isActive: z.boolean().default(true),
});
export const campusUpdateSchema = patchOf(campusSchema.omit({ institutionId: true }));

/** FR-019 */
export const departmentSchema = z.object({
  institutionId: z.uuid(),
  code: codeSchema,
  name: trimmed(120),
  nameBn: optionalText(120),
  isActive: z.boolean().default(true),
});
export const departmentUpdateSchema = patchOf(departmentSchema.omit({ institutionId: true }));

const endAfterStart = { path: ["endDate"], message: "End date must be after the start date" };

/** FR-020 — overlaps are also rejected by a database exclusion constraint. */
export const academicYearSchema = z
  .object({ institutionId: z.uuid(), name: trimmed(40), startDate: isoDate, endDate: isoDate, isCurrent: z.boolean().default(false) })
  .refine((v) => v.endDate > v.startDate, endAfterStart);
export const termSchema = z
  .object({ academicYearId: z.uuid(), name: trimmed(60), nameBn: optionalText(60), sequence: z.number().int().min(1).max(12), startDate: isoDate, endDate: isoDate })
  .refine((v) => v.endDate > v.startDate, endAfterStart);

/** FR-021/024 — configurable, not hardcoded; covers Bangladesh classes 1–12 and HSC groups. */
export const CLASS_LEVEL = ["PRE_PRIMARY", "PRIMARY", "JUNIOR_SECONDARY", "SECONDARY", "HIGHER_SECONDARY", "TERTIARY", "OTHER"] as const;
export const STREAM = ["GENERAL", "SCIENCE", "BUSINESS_STUDIES", "HUMANITIES", "VOCATIONAL"] as const;

export const classSchema = z.object({
  institutionId: z.uuid(),
  code: codeSchema,
  name: trimmed(80),
  nameBn: optionalText(80),
  level: z.enum(CLASS_LEVEL),
  stream: z.enum(STREAM).default("GENERAL"),
  sortOrder: z.number().int().min(0).max(999).default(0),
  isActive: z.boolean().default(true),
});
export const classUpdateSchema = patchOf(classSchema.omit({ institutionId: true }));

export const sectionSchema = z.object({
  classId: z.uuid(),
  campusId: z.uuid(),
  name: trimmed(20),
  nameBn: optionalText(20),
  capacity: z.number().int().min(1).max(500).nullable().default(null),
  isActive: z.boolean().default(true),
});
export const sectionUpdateSchema = patchOf(sectionSchema.omit({ classId: true }));

export const SUBJECT_TYPE = ["COMPULSORY", "ELECTIVE", "OPTIONAL", "RELIGIOUS"] as const;
export const subjectSchema = z.object({
  institutionId: z.uuid(),
  code: codeSchema,
  name: trimmed(100),
  nameBn: optionalText(100),
  type: z.enum(SUBJECT_TYPE).default("COMPULSORY"),
  isActive: z.boolean().default(true),
});
export const subjectUpdateSchema = patchOf(subjectSchema.omit({ institutionId: true }));

/** Replaces a class's subject list (FR-042 class–subject relationships). */
export const classSubjectsSchema = z.object({
  subjects: z
    .array(z.object({ subjectId: z.uuid(), isOptional: z.boolean().default(false), sortOrder: z.number().int().min(0).default(0) }))
    .max(40)
    .refine((list) => new Set(list.map((s) => s.subjectId)).size === list.length, "A subject is listed twice"),
});

/**
 * FR-022 / BR-005 — versioned grading. Bands are defined by their MINIMUM percentage only;
 * each band runs up to the next band's minimum, so there can be no gaps or overlaps.
 */
export const gradeBandSchema = z.object({
  letter: trimmed(4),
  minPercent: z.number().min(0).max(100).multipleOf(0.01),
  gradePoint: z.number().min(0).max(10).multipleOf(0.01),
  isPass: z.boolean(),
  remark: optionalText(40),
});
export const gradingVersionSchema = z.object({
  bands: z
    .array(gradeBandSchema)
    .min(2)
    .max(20)
    .superRefine((bands, ctx) => {
      const mins = bands.map((b) => b.minPercent);
      if (new Set(mins).size !== mins.length) ctx.addIssue({ code: "custom", message: "Two bands start at the same percentage" });
      if (!mins.includes(0)) ctx.addIssue({ code: "custom", message: "One band must start at 0% so every mark gets a grade" });
      if (new Set(bands.map((b) => b.letter)).size !== bands.length) ctx.addIssue({ code: "custom", message: "Grade letters must be unique" });
      const sorted = [...bands].sort((a, b) => b.minPercent - a.minPercent);
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i]!.gradePoint > sorted[i - 1]!.gradePoint)
          ctx.addIssue({ code: "custom", message: `Grade point of ${sorted[i]!.letter} exceeds a higher band` });
      }
    }),
  effectiveFrom: isoDate,
  notes: optionalText(300),
});
export const gradingScaleSchema = z.object({
  institutionId: z.uuid(),
  code: codeSchema,
  name: trimmed(80),
  maxGradePoint: z.number().min(1).max(10).multipleOf(0.01),
  initialVersion: gradingVersionSchema,
});

/** Bangladesh SSC/HSC GPA 5.00 template (configurable starting point, not hardcoded). */
export const BD_GPA5_BANDS: z.input<typeof gradeBandSchema>[] = [
  { letter: "A+", minPercent: 80, gradePoint: 5, isPass: true },
  { letter: "A", minPercent: 70, gradePoint: 4, isPass: true },
  { letter: "A-", minPercent: 60, gradePoint: 3.5, isPass: true },
  { letter: "B", minPercent: 50, gradePoint: 3, isPass: true },
  { letter: "C", minPercent: 40, gradePoint: 2, isPass: true },
  { letter: "D", minPercent: 33, gradePoint: 1, isPass: true },
  { letter: "F", minPercent: 0, gradePoint: 0, isPass: false },
];

/** Derives display ranges ("80–100") from minimum thresholds. */
export function bandRanges<T extends { minPercent: number }>(bands: T[]) {
  const sorted = [...bands].sort((a, b) => b.minPercent - a.minPercent);
  return sorted.map((b, i) => ({ ...b, maxPercent: i === 0 ? 100 : Math.round((sorted[i - 1]!.minPercent - 0.01) * 100) / 100 }));
}
