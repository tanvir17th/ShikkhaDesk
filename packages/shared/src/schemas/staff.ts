import { z } from "zod";
import { passwordSchema } from "./auth.ts";
import { bdMobileSchema, isoDate, optionalText, patchOf, trimmed } from "./common.ts";

export const EMPLOYMENT_STATUS = ["ACTIVE", "ON_LEAVE", "SUSPENDED", "RESIGNED", "TERMINATED", "RETIRED", "ARCHIVED"] as const;
export type EmploymentStatus = (typeof EMPLOYMENT_STATUS)[number];
/** Employment is over: open teaching assignments end. */
export const EMPLOYMENT_ENDED: readonly EmploymentStatus[] = ["RESIGNED", "TERMINATED", "RETIRED", "ARCHIVED"];
/** The login is suspended too (reactivating employment does NOT silently restore it). */
export const EMPLOYMENT_BLOCKS_LOGIN: readonly EmploymentStatus[] = ["SUSPENDED", ...EMPLOYMENT_ENDED];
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
/** Profile edits only. Status has its own endpoint (reason + audit), so it is rejected here. */
export const employeeUpdateSchema = patchOf(employeeSchema.omit({ employeeNo: true })).strict();
export const employeeStatusSchema = z.object({ status: z.enum(EMPLOYMENT_STATUS), reason: z.string().trim().min(5).max(500) });

// ── Staff logins (FR-003, FR-039) ──────────────────────────────────────────────
/** Roles a staff login can start with, and the scope each is granted at. */
export const STAFF_LOGIN_ROLES = { TEACHER: "CAMPUS", CAMPUS_ADMIN: "CAMPUS", ACADEMIC_COORDINATOR: "INSTITUTION", ACCOUNTANT: "INSTITUTION", ADMISSION_OFFICER: "INSTITUTION", INSTITUTION_ADMIN: "INSTITUTION" } as const;
export type StaffLoginRole = keyof typeof STAFF_LOGIN_ROLES;
const staffLoginRole = z.enum(Object.keys(STAFF_LOGIN_ROLES) as [StaffLoginRole, ...StaffLoginRole[]]);
export const staffInviteSchema = z.object({ roleKey: staffLoginRole.default("TEACHER"), sendEmail: z.boolean().default(false), expiresInDays: z.number().int().min(1).max(30).default(7) });
export const staffAccountSchema = z.object({ roleKey: staffLoginRole.default("TEACHER"), loginWith: z.enum(["email", "phone"]), password: passwordSchema, mustChangePassword: z.boolean().default(true) });
export const staffPasswordResetSchema = z.object({ password: passwordSchema, mustChangePassword: z.boolean().default(true) });
export const staffLoginToggleSchema = z.object({ active: z.boolean(), reason: z.string().trim().min(5).max(500) });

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
