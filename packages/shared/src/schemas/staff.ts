import { z } from "zod";
import { bdMobileSchema, isoDate, optionalText, trimmed } from "./common.ts";

export const EMPLOYMENT_STATUS = ["ACTIVE", "ON_LEAVE", "RESIGNED", "TERMINATED", "RETIRED"] as const;
export const EMPLOYMENT_TYPE = ["PERMANENT", "CONTRACT", "PART_TIME", "GUEST"] as const;

/** FR-038/039 — employee number unique per tenant; auto-generated when omitted. */
export const employeeSchema = z.object({
  employeeNo: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,20}$/).optional(),
  fullName: trimmed(120),
  fullNameBn: optionalText(120),
  designation: trimmed(80),
  departmentId: z.uuid().nullable().optional(),
  campusId: z.uuid(),
  phone: bdMobileSchema,
  email: z.email().optional().nullable(),
  joinDate: isoDate,
  employmentType: z.enum(EMPLOYMENT_TYPE).default("PERMANENT"),
  isTeacher: z.boolean().default(false),
  qualification: optionalText(200),
  specialization: optionalText(120),
});
export const employeeUpdateSchema = employeeSchema.omit({ employeeNo: true }).partial().extend({
  status: z.enum(EMPLOYMENT_STATUS).optional(),
});

export const ASSIGNMENT_ROLE = ["SUBJECT_TEACHER", "CLASS_TEACHER"] as const;

/** FR-040 — effective-dated; overlapping duplicates are rejected by an exclusion constraint. */
export const teacherAssignmentSchema = z
  .object({
    teacherId: z.uuid(),
    academicYearId: z.uuid(),
    sectionId: z.uuid(),
    subjectId: z.uuid().nullable().optional(),
    role: z.enum(ASSIGNMENT_ROLE),
    effectiveFrom: isoDate,
    effectiveTo: isoDate.nullable().optional(),
  })
  .refine((v) => (v.role === "SUBJECT_TEACHER") === !!v.subjectId, {
    path: ["subjectId"],
    message: "Subject teachers need a subject; class teachers must not have one",
  })
  .refine((v) => !v.effectiveTo || v.effectiveTo >= v.effectiveFrom, { path: ["effectiveTo"], message: "End date is before the start date" });

export const endAssignmentSchema = z.object({ effectiveTo: isoDate });
