import { z } from "zod";
import { isoDate } from "./common.ts";

/** FR-048 */
export const ATTENDANCE_STATUS = ["PRESENT", "ABSENT", "LATE", "EXCUSED"] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUS)[number];
export const ATTENDANCE_SESSION_STATUS = ["DRAFT", "SUBMITTED"] as const;

/** Roster lookup / session key: one session per section + date (+ subject + period). */
export const attendanceKeySchema = z.object({
  sectionId: z.uuid(),
  date: isoDate,
  subjectId: z.uuid().optional().nullable(),
  period: z.coerce.number().int().min(1).max(12).optional().nullable(),
});

/** FR-047: save a draft or submit (locks the session; later changes need a correction). */
export const saveAttendanceSchema = attendanceKeySchema.extend({
  submit: z.boolean().default(false),
  records: z
    .array(z.object({ studentId: z.uuid(), status: z.enum(ATTENDANCE_STATUS), remark: z.string().trim().max(200).optional().nullable() }))
    .min(1)
    .max(500)
    .refine((r) => new Set(r.map((x) => x.studentId)).size === r.length, "A student appears twice"),
});
export type SaveAttendanceInput = z.infer<typeof saveAttendanceSchema>;

/** FR-050 / BR-007 */
export const attendanceCorrectionSchema = z.object({
  status: z.enum(ATTENDANCE_STATUS),
  reason: z.string().trim().min(5).max(500),
});

export const attendanceSummaryQuerySchema = z
  .object({ sectionId: z.uuid(), from: isoDate, to: isoDate, subjectId: z.uuid().optional() })
  .refine((v) => v.to >= v.from, { path: ["to"], message: "End date is before the start date" });

/**
 * Attendance percentage policy (FR-051): late counts as attended, excused days are
 * removed from the denominator. Kept here so API, UI and reports agree.
 */
export function attendancePercent(c: { present: number; late: number; absent: number; excused: number }) {
  const counted = c.present + c.late + c.absent;
  return counted === 0 ? null : Math.round(((c.present + c.late) / counted) * 10_000) / 100;
}
