import { z } from "zod";
import { bdMobileSchema, codeSchema, isoDate, optionalText, trimmed } from "./common.ts";
import { GENDER, GUARDIAN_RELATIONSHIP } from "./student.ts";

// ═══════════════════════════════════════════════════════════════════════════════
// Admissions (FR-034 – FR-037)
// ═══════════════════════════════════════════════════════════════════════════════

export const ADMISSION_STATUS = ["SUBMITTED", "SHORTLISTED", "WAITLISTED", "OFFERED", "ACCEPTED", "REJECTED", "ENROLLED", "WITHDRAWN"] as const;
export type AdmissionStatus = (typeof ADMISSION_STATUS)[number];

/** Allowed workflow moves. ENROLLED is reached ONLY through conversion (never a plain transition). */
export const ADMISSION_TRANSITIONS: Record<AdmissionStatus, readonly AdmissionStatus[]> = {
  SUBMITTED: ["SHORTLISTED", "WAITLISTED", "REJECTED", "WITHDRAWN"],
  SHORTLISTED: ["OFFERED", "WAITLISTED", "REJECTED", "WITHDRAWN"],
  WAITLISTED: ["SHORTLISTED", "OFFERED", "REJECTED", "WITHDRAWN"],
  OFFERED: ["ACCEPTED", "REJECTED", "WITHDRAWN"],
  ACCEPTED: ["WITHDRAWN"],
  REJECTED: [],
  ENROLLED: [],
  WITHDRAWN: [],
};

export const ADMISSION_DOCUMENT_KINDS = ["BIRTH_CERTIFICATE", "PHOTO", "PREVIOUS_RESULT", "TRANSFER_CERTIFICATE", "GUARDIAN_NID", "OTHER"] as const;
/** Checklist created with every application; the first three are required to convert. */
export const DEFAULT_ADMISSION_CHECKLIST: { kind: (typeof ADMISSION_DOCUMENT_KINDS)[number]; required: boolean }[] = [
  { kind: "BIRTH_CERTIFICATE", required: true },
  { kind: "PHOTO", required: true },
  { kind: "PREVIOUS_RESULT", required: true },
  { kind: "TRANSFER_CERTIFICATE", required: false },
  { kind: "GUARDIAN_NID", required: false },
];
export const DOCUMENT_STATUS = ["PENDING", "VERIFIED", "REJECTED"] as const;

export const admissionApplicationSchema = z.object({
  academicYearId: z.uuid(),
  classId: z.uuid(),
  campusId: z.uuid().nullable().optional(),
  fullName: trimmed(120),
  fullNameBn: optionalText(120),
  dateOfBirth: isoDate,
  gender: z.enum(GENDER),
  birthRegNo: optionalText(17).refine((v) => !v || /^\d{17}$/.test(v), "Birth registration number has 17 digits"),
  previousSchool: optionalText(160),
  previousResult: optionalText(60),
  address: optionalText(300),
  guardianName: trimmed(120),
  guardianPhone: bdMobileSchema,
  guardianEmail: z.email().optional().nullable(),
  guardianRelationship: z.enum(GUARDIAN_RELATIONSHIP),
});
export type AdmissionApplicationInput = z.infer<typeof admissionApplicationSchema>;

/** Public online form: same fields + the institution it is for + a honeypot. */
export const onlineApplicationSchema = admissionApplicationSchema.extend({
  institutionCode: codeSchema,
  /** Must stay empty — bots fill every field. */
  website: z.string().max(0).optional(),
  idempotencyKey: z.uuid(),
});

export const admissionTransitionSchema = z.object({
  to: z.enum(ADMISSION_STATUS).exclude(["ENROLLED"]),
  note: z.string().trim().min(3).max(500),
});

export const admissionDocumentUpdateSchema = z.object({
  status: z.enum(DOCUMENT_STATUS),
  fileId: z.uuid().nullable().optional(),
  note: optionalText(300),
});

/** FR-037: accepted applicant → Student + Enrollment. Idempotent per application. */
export const admissionConvertSchema = z.object({
  sectionId: z.uuid(),
  rollNo: z.number().int().min(1).max(9999).nullable().optional(),
  admissionDate: isoDate,
});

export const admissionListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(100).optional(),
  status: z.enum(ADMISSION_STATUS).optional(),
  classId: z.uuid().optional(),
  academicYearId: z.uuid().optional(),
});

// ═══════════════════════════════════════════════════════════════════════════════
// Timetable (FR-044 – FR-046)
// ═══════════════════════════════════════════════════════════════════════════════

/** 0 = Sunday … 6 = Saturday. Bangladeshi schools usually run Sunday–Thursday. */
export const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;
export const DEFAULT_SCHOOL_DAYS = [0, 1, 2, 3, 4] as const;
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour HH:MM");

export const ROOM_TYPES = ["CLASSROOM", "LAB", "LIBRARY", "HALL", "OFFICE", "OTHER"] as const;
export type RoomType = (typeof ROOM_TYPES)[number];
export const roomSchema = z.object({
  campusId: z.uuid(),
  code: codeSchema,
  name: trimmed(80),
  capacity: z.number().int().min(1).max(2000).nullable().optional(),
  type: z.enum(ROOM_TYPES).default("CLASSROOM"),
  isActive: z.boolean().default(true),
});
/** Edit / deactivate a room (campus is fixed once created). */
export const roomUpdateSchema = z
  .object({ code: codeSchema, name: trimmed(80), capacity: z.number().int().min(1).max(2000).nullable(), type: z.enum(ROOM_TYPES), isActive: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

/** One bell-schedule row. */
export const periodRowSchema = z
  .object({
    number: z.number().int().min(1).max(12),
    label: optionalText(40),
    startTime: hhmm,
    endTime: hhmm,
    isBreak: z.boolean().default(false),
  })
  .refine((v) => v.endTime > v.startTime, { path: ["endTime"], message: "Ends before it starts" });
export const periodsSchema = z.object({ institutionId: z.uuid(), periods: z.array(periodRowSchema).max(12) });

export const timetableEntrySchema = z.object({
  academicYearId: z.uuid(),
  sectionId: z.uuid(),
  dayOfWeek: z.number().int().min(0).max(6),
  period: z.number().int().min(1).max(12),
  subjectId: z.uuid(),
  teacherId: z.uuid().nullable().optional(),
  roomId: z.uuid().nullable().optional(),
});
export type TimetableEntryInput = z.infer<typeof timetableEntrySchema>;

export const TIMETABLE_CONFLICTS = ["SECTION_BUSY", "TEACHER_BUSY", "ROOM_BUSY"] as const;
export type TimetableConflictKind = (typeof TIMETABLE_CONFLICTS)[number];
export interface TimetableConflict {
  kind: TimetableConflictKind;
  /** The entry already occupying the slot. */
  entryId: string;
  sectionLabel: string;
  subjectCode: string;
}

/** Pure conflict finder — the same rules the database enforces with unique indexes. */
export function findTimetableConflicts<E extends { id: string; sectionId: string; dayOfWeek: number; period: number; teacherId: string | null; roomId: string | null }>(
  candidate: { id?: string; sectionId: string; dayOfWeek: number; period: number; teacherId: string | null; roomId: string | null },
  existing: E[],
): { kind: TimetableConflictKind; entry: E }[] {
  const out: { kind: TimetableConflictKind; entry: E }[] = [];
  for (const e of existing) {
    if (e.id === candidate.id || e.dayOfWeek !== candidate.dayOfWeek || e.period !== candidate.period) continue;
    if (e.sectionId === candidate.sectionId) out.push({ kind: "SECTION_BUSY", entry: e });
    if (candidate.teacherId && e.teacherId === candidate.teacherId) out.push({ kind: "TEACHER_BUSY", entry: e });
    if (candidate.roomId && e.roomId === candidate.roomId) out.push({ kind: "ROOM_BUSY", entry: e });
  }
  return out;
}

// ═══════════════════════════════════════════════════════════════════════════════
// Announcements & notifications (FR-070 – FR-074)
// ═══════════════════════════════════════════════════════════════════════════════

export const ANNOUNCEMENT_AUDIENCE = ["EVERYONE", "STAFF", "STUDENTS", "GUARDIANS"] as const;
export type AnnouncementAudience = (typeof ANNOUNCEMENT_AUDIENCE)[number];

export const announcementSchema = z.object({
  institutionId: z.uuid(),
  title: trimmed(160),
  body: z.string().trim().min(1).max(5000),
  audience: z.enum(ANNOUNCEMENT_AUDIENCE),
  /** Narrow STUDENTS/GUARDIANS/EVERYONE to one class or section. */
  classId: z.uuid().nullable().optional(),
  sectionId: z.uuid().nullable().optional(),
  pinned: z.boolean().default(false),
  expiresAt: isoDate.nullable().optional(),
});
export type AnnouncementInput = z.infer<typeof announcementSchema>;

export const notificationListQuerySchema = z.object({
  unread: z.stringbool().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export const markNotificationsSchema = z.object({ ids: z.array(z.uuid()).max(200).optional(), all: z.boolean().optional() })
  .refine((v) => !!v.all !== !!v.ids?.length, { message: "Send ids or all: true" });

// ═══════════════════════════════════════════════════════════════════════════════
// Portals (FR-075 – FR-078)
// ═══════════════════════════════════════════════════════════════════════════════

export const portalMonthQuerySchema = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional() });
