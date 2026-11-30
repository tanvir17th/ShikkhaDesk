import { z } from "zod";
import { bdMobileSchema, isoDate, optionalText, trimmed, patchOf } from "./common.ts";

/** FR-028 */
export const STUDENT_STATUS = ["APPLICANT", "ACTIVE", "TRANSFERRED", "GRADUATED", "WITHDRAWN", "ARCHIVED"] as const;
export type StudentStatus = (typeof STUDENT_STATUS)[number];

/** Allowed lifecycle transitions. Everything else is rejected. */
export const STUDENT_TRANSITIONS: Record<StudentStatus, readonly StudentStatus[]> = {
  APPLICANT: ["ACTIVE", "WITHDRAWN", "ARCHIVED"],
  ACTIVE: ["TRANSFERRED", "GRADUATED", "WITHDRAWN"],
  TRANSFERRED: ["ACTIVE", "ARCHIVED"],
  GRADUATED: ["ARCHIVED"],
  WITHDRAWN: ["ACTIVE", "ARCHIVED"],
  ARCHIVED: [],
};

export const GENDER = ["FEMALE", "MALE", "OTHER"] as const;
export const BLOOD_GROUP = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;
export const RELIGION = ["ISLAM", "HINDUISM", "BUDDHISM", "CHRISTIANITY", "OTHER"] as const;
export const GUARDIAN_RELATIONSHIP = ["FATHER", "MOTHER", "LEGAL_GUARDIAN", "GRANDPARENT", "SIBLING", "UNCLE", "AUNT", "OTHER"] as const;
export const ENROLLMENT_STATUS = ["ACTIVE", "PROMOTED", "REPEATED", "COMPLETED", "TRANSFERRED_OUT", "WITHDRAWN"] as const;

export const guardianSchema = z.object({
  fullName: trimmed(120),
  fullNameBn: optionalText(120),
  phone: bdMobileSchema,
  email: z.email().optional().nullable(),
  occupation: optionalText(80),
  /** National ID — sensitive, shown only to student.manage holders. */
  nid: optionalText(17).refine((v) => !v || /^(\d{10}|\d{13}|\d{17})$/.test(v), "NID has 10, 13 or 17 digits"),
  address: optionalText(300),
});
export const guardianUpdateSchema = patchOf(guardianSchema);

export const guardianLinkSchema = z
  .object({
    /** Link an existing guardian (sibling case) … */
    guardianId: z.uuid().optional(),
    /** … or create a new one. */
    guardian: guardianSchema.optional(),
    relationship: z.enum(GUARDIAN_RELATIONSHIP),
    isPrimary: z.boolean().default(false),
    livesWithStudent: z.boolean().default(true),
  })
  .refine((v) => !!v.guardianId !== !!v.guardian, { message: "Provide either guardianId or a new guardian" });

export const emergencyContactSchema = z.object({
  name: trimmed(120),
  relationship: trimmed(40),
  phone: bdMobileSchema,
});

export const studentProfileSchema = z.object({
  fullName: trimmed(120),
  fullNameBn: optionalText(120),
  dateOfBirth: isoDate,
  gender: z.enum(GENDER),
  bloodGroup: z.enum(BLOOD_GROUP).nullable().optional(),
  religion: z.enum(RELIGION).nullable().optional(),
  nationality: z.string().trim().max(40).default("Bangladeshi"),
  /** Birth registration number — sensitive (FR-026). */
  birthRegNo: optionalText(17).refine((v) => !v || /^\d{17}$/.test(v), "Birth registration number has 17 digits"),
  phone: bdMobileSchema.nullable().optional(),
  email: z.email().nullable().optional(),
  presentAddress: optionalText(300),
  permanentAddress: optionalText(300),
  photoFileId: z.uuid().nullable().optional(),
});

/** FR-025: create a student with guardians, emergency contacts and (optionally) a first enrollment. */
export const createStudentSchema = studentProfileSchema.extend({
  institutionId: z.uuid(),
  studentNo: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,24}$/).optional(),
  status: z.enum(["APPLICANT", "ACTIVE"]).default("ACTIVE"),
  admissionDate: isoDate,
  guardians: z.array(guardianLinkSchema).min(1, "Add at least one guardian").max(4),
  emergencyContacts: z.array(emergencyContactSchema).max(3).default([]),
  enrollment: z
    .object({ academicYearId: z.uuid(), classId: z.uuid(), sectionId: z.uuid(), rollNo: z.number().int().min(1).max(9999).nullable().optional() })
    .optional(),
}).refine((v) => v.status !== "ACTIVE" || !!v.enrollment, { path: ["enrollment"], message: "Active students need a class and section" });
export type CreateStudentInput = z.infer<typeof createStudentSchema>;

export const updateStudentSchema = patchOf(studentProfileSchema).extend({
  emergencyContacts: z.array(emergencyContactSchema).max(3).optional(),
});

export const studentStatusChangeSchema = z.object({
  status: z.enum(STUDENT_STATUS),
  reason: z.string().trim().min(5).max(500),
  effectiveDate: isoDate,
  enrollment: z
    .object({ academicYearId: z.uuid(), classId: z.uuid(), sectionId: z.uuid(), rollNo: z.number().int().min(1).nullable().optional() })
    .optional(),
});

/** FR-043 / BR-004: promotion always creates a NEW enrollment; the old one is closed, never edited. */
export const promoteSchema = z.object({
  fromAcademicYearId: z.uuid(),
  toAcademicYearId: z.uuid(),
  items: z
    .array(
      z.object({
        studentId: z.uuid(),
        outcome: z.enum(["PROMOTED", "REPEATED"]),
        toClassId: z.uuid(),
        toSectionId: z.uuid(),
        rollNo: z.number().int().min(1).max(9999).nullable().optional(),
      }),
    )
    .min(1)
    .max(500),
});

export const studentListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(100).optional(),
  status: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(",") : undefined))
    .pipe(z.array(z.enum(STUDENT_STATUS)).optional()),
  academicYearId: z.uuid().optional(),
  classId: z.uuid().optional(),
  sectionId: z.uuid().optional(),
  campusId: z.uuid().optional(),
  sort: z.enum(["name", "-name", "studentNo", "-studentNo", "createdAt", "-createdAt"]).default("name"),
});
export type StudentListQuery = z.infer<typeof studentListQuerySchema>;

// ── Bulk import (FR-032) ─────────────────────────────────────────────────────

/** Column contract for the CSV template. Order is the template order. */
export const STUDENT_IMPORT_COLUMNS = [
  { key: "student_no", required: false, example: "" },
  { key: "full_name", required: true, example: "Rafi Karim" },
  { key: "full_name_bn", required: false, example: "রাফি করিম" },
  { key: "date_of_birth", required: true, example: "2012-05-14" },
  { key: "gender", required: true, example: "MALE" },
  { key: "class_code", required: true, example: "C8" },
  { key: "section", required: true, example: "A" },
  { key: "roll_no", required: false, example: "12" },
  { key: "admission_date", required: true, example: "2026-01-05" },
  { key: "guardian_name", required: true, example: "Abdul Karim" },
  { key: "guardian_relationship", required: true, example: "FATHER" },
  { key: "guardian_phone", required: true, example: "01712345678" },
  { key: "blood_group", required: false, example: "B+" },
  { key: "present_address", required: false, example: "House 12, Road 5, Dhanmondi" },
] as const;
export type StudentImportColumn = (typeof STUDENT_IMPORT_COLUMNS)[number]["key"];

/** Accepts YYYY-MM-DD or DD/MM/YYYY (common in BD spreadsheets) and normalises to ISO. */
const flexibleDate = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v);
    const iso = dmy ? `${dmy[3]}-${dmy[2]!.padStart(2, "0")}-${dmy[1]!.padStart(2, "0")}` : v;
    if (!z.iso.date().safeParse(iso).success) {
      ctx.addIssue({ code: "custom", message: "Use YYYY-MM-DD or DD/MM/YYYY" });
      return z.NEVER;
    }
    return iso;
  });

const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

export const studentImportRowSchema = z.object({
  student_no: z.preprocess(blankToUndefined, z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,24}$/, "3–24 letters, digits or -").optional()),
  full_name: trimmed(120),
  full_name_bn: z.preprocess(blankToUndefined, z.string().trim().max(120).optional()),
  date_of_birth: flexibleDate,
  gender: z.string().trim().toUpperCase().pipe(z.enum(GENDER, { message: "Use FEMALE, MALE or OTHER" })),
  class_code: z.string().trim().toUpperCase().min(1, "Required"),
  section: z.string().trim().min(1, "Required"),
  roll_no: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(9999).optional()),
  admission_date: flexibleDate,
  guardian_name: trimmed(120),
  guardian_relationship: z.string().trim().toUpperCase().pipe(z.enum(GUARDIAN_RELATIONSHIP, { message: "Use FATHER, MOTHER, LEGAL_GUARDIAN, …" })),
  guardian_phone: bdMobileSchema,
  blood_group: z.preprocess(blankToUndefined, z.string().trim().toUpperCase().pipe(z.enum(BLOOD_GROUP)).optional()),
  present_address: z.preprocess(blankToUndefined, z.string().trim().max(300).optional()),
});
export type StudentImportRow = z.infer<typeof studentImportRowSchema>;

export const importPreviewSchema = z.object({
  academicYearId: z.uuid(),
  /** Raw CSV text, UTF-8. Max ~2 MB / 5,000 rows. */
  csv: z.string().min(1).max(2_000_000),
  fileName: z.string().trim().max(200).optional(),
});

export interface ImportIssue {
  row: number;
  column: StudentImportColumn | "row";
  message: string;
}
export interface ImportPreview {
  jobId: string;
  totalRows: number;
  validRows: number;
  invalidRows: number;
  issues: ImportIssue[];
  /** Guardians that will be reused (sibling links) vs created. */
  guardians: { existing: number; new: number };
  sample: (Partial<StudentImportRow> & { row: number; valid: boolean })[];
  canCommit: boolean;
}
