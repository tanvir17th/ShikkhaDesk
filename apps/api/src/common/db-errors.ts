import type { ErrorCode } from "@shikkhadesk/shared";

/**
 * Database guarantees surface as readable, safe messages. The raw Postgres message and
 * detail (which contain ids/values) are logged server-side only, never returned.
 */
const CONSTRAINTS: Record<string, { code: ErrorCode; message: string }> = {
  academic_years_no_overlap: { code: "CONFLICT", message: "This academic year overlaps another year of the same institution." },
  academic_years_one_current: { code: "CONFLICT", message: "Another academic year is already marked as current." },
  terms_no_overlap: { code: "CONFLICT", message: "This term overlaps another term in the same academic year." },
  terms_within_year: { code: "VALIDATION_FAILED", message: "Term dates must fall within the academic year." },
  teacher_assignments_no_double_subject: { code: "CONFLICT", message: "This section already has a teacher for this subject during these dates." },
  teacher_assignments_no_double_class_teacher: { code: "CONFLICT", message: "This section already has a class teacher during these dates." },
  enrollments_roll_unique: { code: "CONFLICT", message: "This roll number is already taken in the section." },
  enrollments_one_active_per_student: { code: "CONFLICT", message: "The student already has an active enrollment." },
  student_guardians_one_primary: { code: "CONFLICT", message: "The student already has a primary guardian." },
  attendance_sessions_unique_key: { code: "CONFLICT", message: "Attendance for this class, date and period already exists." },
  attendance_date_in_year: { code: "VALIDATION_FAILED", message: "The date must fall within the academic year." },
  marks_within_max: { code: "VALIDATION_FAILED", message: "A mark exceeds the component’s maximum." },
  results_stale: { code: "CONFLICT", message: "Marks changed after results were computed. Recompute before review." },
  students_birth_reg_format: { code: "VALIDATION_FAILED", message: "Birth registration number must have 17 digits." },
};

const GUARDS: [RegExp, { code: ErrorCode; message: string }][] = [
  [/enrollment (placement is immutable|history cannot be deleted)|closed enrollment/, { code: "CONFLICT", message: "Enrollment history can’t be changed. Close the enrollment and create a new one." }],
  [/published grading version|retired grading version|grade bands of a published/, { code: "CONFLICT", message: "Published grading versions are frozen. Create a new version instead." }],
  [/term must fall within/, CONSTRAINTS.terms_within_year!],
  [/is append-only/, { code: "CONFLICT", message: "History records can’t be changed." }],
  [/submitted attendance/, { code: "CONFLICT", message: "Submitted attendance changes only through a correction with a reason." }],
  [/marks are locked|results are frozen/, { code: "CONFLICT", message: "Marks and results are locked at this stage. Published results change only through a revision." }],
  [/correction is stale/, { code: "CONFLICT", message: "Someone changed this record a moment ago. Reload and try again." }],
  [/result status cannot go/, { code: "CONFLICT", message: "That result status change isn’t allowed." }],
  [/exam structure is locked|components with entered marks/, { code: "CONFLICT", message: "The exam structure is locked once marks exist or results leave draft." }],
];

export function mapDatabaseError(err: unknown): { code: ErrorCode; message: string } | null {
  const cause = (err as { meta?: { driverAdapterError?: { cause?: { originalCode?: string; originalMessage?: string; constraint?: unknown } } } })?.meta
    ?.driverAdapterError?.cause;
  if (!cause?.originalCode) return null;
  const msg = cause.originalMessage ?? "";
  const c = cause.constraint;
  const constraint =
    (typeof c === "string" ? c : typeof c === "object" && c && "index" in c ? String((c as { index: unknown }).index) : undefined) ??
    /constraint "([^"]+)"/.exec(msg)?.[1];
  if (constraint && CONSTRAINTS[constraint]) return CONSTRAINTS[constraint];
  for (const [re, out] of GUARDS) if (re.test(msg)) return out;
  switch (cause.originalCode) {
    case "23P01":
    case "23505":
      return { code: "CONFLICT", message: "This conflicts with an existing record." };
    case "23503":
      return { code: "VALIDATION_FAILED", message: "A referenced record doesn’t exist in this institution." };
    case "23514":
      return { code: "VALIDATION_FAILED", message: "Some values are not allowed." };
    default:
      return null;
  }
}
