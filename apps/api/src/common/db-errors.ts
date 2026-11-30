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
  // Phase 5 — fees ledger
  invoices_billing_key_unique: { code: "CONFLICT", message: "This student is already billed for this fee structure and period." },
  payments_provider_txn_unique: { code: "CONFLICT", message: "This gateway transaction has already been recorded." },
  payments_tenant_id_idempotency_key_key: { code: "CONFLICT", message: "This payment was already submitted." },
  payment_reversals_tenant_id_payment_id_key: { code: "CONFLICT", message: "This payment has already been reversed." },
  payment_reversals_tenant_id_idempotency_key_key: { code: "CONFLICT", message: "This reversal was already submitted." },
  invoice_items_paid_range: { code: "CONFLICT", message: "The amount is more than what is still due. The balance may have just changed — reload and try again." },
  invoice_items_discount_range: { code: "CONFLICT", message: "The concession is more than what is still due on this fee line." },
  invoices_void_fields: { code: "VALIDATION_FAILED", message: "A reason of at least 10 characters is required to void an invoice." },
  invoice_void_paid: { code: "CONFLICT", message: "This invoice has payments. Reverse the payments before voiding it." },
  invoice_void_closed: { code: "CONFLICT", message: "This invoice is void and closed." },
  invoice_immutable: { code: "CONFLICT", message: "Issued invoices can’t be edited. Use a concession, or void and re-issue." },
  invoice_scope: { code: "VALIDATION_FAILED", message: "The student, year and fee types must belong to the same institution." },
  fee_structure_scope: { code: "VALIDATION_FAILED", message: "Year, class, campus and fee types must belong to the same institution." },
  concession_sod: { code: "FORBIDDEN", message: "A concession must be approved by someone other than the person who requested it." },
  concession_decided: { code: "CONFLICT", message: "This concession has already been decided." },
  payment_transition: { code: "CONFLICT", message: "That payment status change isn’t allowed." },
  payment_immutable: { code: "CONFLICT", message: "Recorded payments can’t be edited. Reverse the payment instead." },
  payment_scope: { code: "VALIDATION_FAILED", message: "The payment and the student/invoice don’t match." },
  allocation_scope: { code: "VALIDATION_FAILED", message: "A payment can only be applied to the same student’s invoices." },
  allocation_overflow: { code: "CONFLICT", message: "Allocations would exceed the payment amount." },
  allocation_payment_state: { code: "CONFLICT", message: "Only confirmed payments can be applied or receipted." },
  payment_balance: { code: "CONFLICT", message: "The ledger did not balance; nothing was saved." },
  reversal_amount: { code: "VALIDATION_FAILED", message: "A reversal must cover the full payment amount." },
  financial_no_delete: { code: "CONFLICT", message: "Financial records can’t be deleted. Void or reverse instead." },
  // Phase 6
  timetable_entries_tenant_id_academic_year_id_section_id_day_of_week_period_key: { code: "CONFLICT", message: "This section already has a class in that period." },
  timetable_teacher_slot: { code: "CONFLICT", message: "That teacher is already teaching another class in this period." },
  timetable_room_slot: { code: "CONFLICT", message: "That room is already booked in this period." },
  timetable_scope: { code: "VALIDATION_FAILED", message: "Room, section and year must belong to the same campus and institution." },
  admission_transition: { code: "CONFLICT", message: "That admission status change isn’t allowed." },
  admission_closed: { code: "CONFLICT", message: "This application is closed." },
  admission_documents_incomplete: { code: "CONFLICT", message: "Verify every required document first." },
  admission_scope: { code: "VALIDATION_FAILED", message: "Class, year and campus must belong to the institution." },
  admission_guardian_phone: { code: "VALIDATION_FAILED", message: "Use an 11-digit Bangladeshi mobile number." },
  students_user_unique: { code: "CONFLICT", message: "This login is already linked to another student." },
  guardians_user_unique: { code: "CONFLICT", message: "This login is already linked to another guardian." },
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
  // Trigger-raised errors: the pg adapter drops RAISE … CONSTRAINT, so match the message.
  [/financial records cannot be deleted/, CONSTRAINTS.financial_no_delete!],
  [/maintained by the ledger|invoice totals are derived|invoice items are immutable|invoice identity is immutable|items cannot be added/, CONSTRAINTS.invoice_immutable!],
  [/an invoice with payments cannot be voided/, CONSTRAINTS.invoice_void_paid!],
  [/void invoice is closed|invoice is void/, CONSTRAINTS.invoice_void_closed!],
  [/decided by someone other than the requester/, CONSTRAINTS.concession_sod!],
  [/concession has already been decided/, CONSTRAINTS.concession_decided!],
  [/payment details are immutable|provider transaction id is immutable/, CONSTRAINTS.payment_immutable!],
  [/payment cannot move from|only through a reversal record|only a confirmed payment can be reversed|gateway payments start pending/, CONSTRAINTS.payment_transition!],
  [/allocations exceed|cannot reverse more than/, CONSTRAINTS.allocation_overflow!],
  [/only confirmed payments can be|receipts are issued only/, CONSTRAINTS.allocation_payment_state!],
  [/out of balance|must net to zero|cannot carry allocations/, CONSTRAINTS.payment_balance!],
  [/admission cannot move from|admission status changes need a history/, CONSTRAINTS.admission_transition!],
  [/enrolled application is closed|the application is closed/, CONSTRAINTS.admission_closed!],
  [/required documents are not verified/, CONSTRAINTS.admission_documents_incomplete!],
  [/room is on another campus|year and section belong to different/, CONSTRAINTS.timetable_scope!],
  [/belong to the institution|belongs to another institution|belong to the invoice institution|belongs to another student|different students/, { code: "VALIDATION_FAILED", message: "The records you linked belong to different students or institutions." }],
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
    case "42501":
      // Raised by integrity triggers (immutable / closed records). Never a 500.
      return { code: "CONFLICT", message: "This change isn’t allowed for this record." };
    default:
      return null;
  }
}
