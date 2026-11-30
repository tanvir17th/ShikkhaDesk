import { z } from "zod";
import { codeSchema, isoDate, optionalText, trimmed } from "./common.ts";
import { minorSchema, positiveMinorSchema } from "./money.ts";

export const FEE_CATEGORY = ["TUITION", "ADMISSION", "EXAM", "LAB", "TRANSPORT", "LIBRARY", "SESSION", "OTHER"] as const;
export const FEE_FREQUENCY = ["ONE_TIME", "MONTHLY", "TERM", "YEARLY"] as const;
export const INVOICE_STATUS = ["ISSUED", "PARTIALLY_PAID", "PAID", "VOID"] as const;
export const PAYMENT_METHOD = ["CASH", "BANK_TRANSFER", "MOBILE_BANKING", "ONLINE_GATEWAY", "CHEQUE"] as const;
export const PAYMENT_STATUS = ["PENDING", "CONFIRMED", "FAILED", "REVERSED"] as const;
export const CONCESSION_TYPE = ["DISCOUNT", "SCHOLARSHIP", "WAIVER"] as const;
export const CONCESSION_STATUS = ["PENDING", "APPROVED", "REJECTED"] as const;
export const REVERSAL_TYPE = ["REVERSAL", "REFUND"] as const;

/** FR-061 */
export const feeTypeSchema = z.object({
  institutionId: z.uuid(),
  code: codeSchema,
  name: trimmed(80),
  nameBn: optionalText(80),
  category: z.enum(FEE_CATEGORY),
  frequency: z.enum(FEE_FREQUENCY),
  isActive: z.boolean().default(true),
});

export const feeStructureSchema = z.object({
  institutionId: z.uuid(),
  academicYearId: z.uuid(),
  classId: z.uuid(),
  /** Null = applies to every campus of the institution. */
  campusId: z.uuid().nullable().optional(),
  name: trimmed(120),
  items: z
    .array(z.object({ feeTypeId: z.uuid(), label: trimmed(80), amountMinor: positiveMinorSchema }))
    .min(1)
    .max(40),
});

/** FR-062: bulk generation is idempotent per (student, structure, billing period). */
export const bulkInvoiceSchema = z.object({
  feeStructureId: z.uuid(),
  itemIds: z.array(z.uuid()).min(1),
  /** e.g. "2026-12" or "HY-2026". Same period twice = no second invoice. */
  period: z.string().trim().regex(/^[A-Za-z0-9-]{2,20}$/, "Use letters, digits or -"),
  issueDate: isoDate,
  dueDate: isoDate,
  sectionId: z.uuid().optional(),
  dryRun: z.boolean().default(false),
}).refine((v) => v.dueDate >= v.issueDate, { path: ["dueDate"], message: "Due date is before the issue date" });

export const manualInvoiceSchema = z.object({
  studentId: z.uuid(),
  issueDate: isoDate,
  dueDate: isoDate,
  note: optionalText(300),
  items: z.array(z.object({ feeTypeId: z.uuid(), description: trimmed(120), amountMinor: positiveMinorSchema })).min(1).max(30),
}).refine((v) => v.dueDate >= v.issueDate, { path: ["dueDate"], message: "Due date is before the issue date" });

export const voidInvoiceSchema = z.object({ reason: z.string().trim().min(10).max(500) });

/** FR-063: requested by one person, approved by ANOTHER. */
export const concessionRequestSchema = z.object({
  invoiceItemId: z.uuid(),
  type: z.enum(CONCESSION_TYPE),
  amountMinor: positiveMinorSchema,
  reason: z.string().trim().min(10).max(500),
});
export const concessionDecisionSchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
  note: z.string().trim().min(3).max(500),
});

/** FR-064/065 — idempotency key required (BR-010). */
export const recordPaymentSchema = z.object({
  idempotencyKey: z.uuid(),
  studentId: z.uuid(),
  method: z.enum(PAYMENT_METHOD).exclude(["ONLINE_GATEWAY"]),
  amountMinor: positiveMinorSchema,
  receivedOn: isoDate,
  reference: optionalText(80),
  payerName: optionalText(120),
  note: optionalText(300),
  /** Omit for oldest-due-first allocation. */
  allocations: z.array(z.object({ invoiceItemId: z.uuid(), amountMinor: positiveMinorSchema })).max(100).optional(),
}).refine((v) => v.method === "CASH" || !!v.reference, { path: ["reference"], message: "A transaction / cheque reference is required for non-cash payments" });
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;

/** BR-011: confirmed payments are never deleted — they are reversed or refunded. */
export const reversePaymentSchema = z.object({
  idempotencyKey: z.uuid(),
  type: z.enum(REVERSAL_TYPE),
  reason: z.string().trim().min(10).max(500),
  refundReference: optionalText(80),
});

export const initiateOnlinePaymentSchema = z.object({
  idempotencyKey: z.uuid(),
  invoiceId: z.uuid(),
  amountMinor: positiveMinorSchema,
  provider: z.enum(["sandbox"]),
});

/** Gateway webhook body (sandbox provider; real adapters map theirs to this). */
export const gatewayWebhookSchema = z.object({
  merchantRef: z.uuid(),
  providerTxnId: z.string().trim().min(4).max(80),
  status: z.enum(["SUCCESS", "FAILED"]),
  amountMinor: minorSchema,
  currency: z.string().length(3),
});

export const REPORTS = ["student-ledger", "outstanding-dues", "daily-collection", "exam-tabulation"] as const;
export type ReportKey = (typeof REPORTS)[number];
export const reportQuerySchema = z.object({
  studentId: z.uuid().optional(),
  academicYearId: z.uuid().optional(),
  classId: z.uuid().optional(),
  sectionId: z.uuid().optional(),
  examClassId: z.uuid().optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  minDueMinor: minorSchema.optional(),
});
export type ReportQuery = z.infer<typeof reportQuerySchema>;
export const exportAuditSchema = z.object({ report: z.enum(REPORTS), format: z.enum(["csv", "pdf"]), filters: reportQuerySchema, rows: z.number().int().min(0) });

/** CSV with Excel-friendly BOM and formula-injection protection (=, +, -, @ prefixed). */
export function toCsv(headers: string[], rows: (string | number | bigint | null | undefined)[][]): string {
  const cell = (v: unknown) => {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `﻿${[headers, ...rows].map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;
}
