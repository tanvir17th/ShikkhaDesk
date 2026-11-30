"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { createFormatter, type FormatContext } from "@shikkhadesk/locale";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { api, qs } from "./api";
import type { Paginated, StudentListItem } from "./types";

/** Money arrives as decimal strings of paisa; it is formatted with BigInt only — never floats. */
export function useMoney() {
  const lang = useLocale();
  return useMemo(() => {
    const fmt = createFormatter(lang === "bn" ? "bn" : "en");
    const money = (minor: string | bigint | null | undefined, ctx: FormatContext = "data") => (minor == null ? "—" : fmt.money(BigInt(minor), ctx));
    return { fmt, money };
  }, [lang]);
}

export function Money({ minor, className, ctx }: { minor: string | bigint | null | undefined; className?: string; ctx?: FormatContext }) {
  const { money } = useMoney();
  return <span className={cn("num whitespace-nowrap", className)}>{money(minor, ctx)}</span>;
}

/** "1250.50" for an <input> (no grouping, no symbol). */
export const minorToInput = (minor: string | bigint) => {
  const v = BigInt(minor);
  return `${v / 100n}${v % 100n ? `.${String(v % 100n).padStart(2, "0")}` : ""}`;
};

const STATUS_TONE: Record<string, string> = {
  ISSUED: "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  PARTIALLY_PAID: "border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-300",
  PAID: "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  CONFIRMED: "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  APPROVED: "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  VOID: "border-border bg-muted text-muted-foreground line-through",
  REVERSED: "border-red-500/40 bg-red-500/10 text-red-800 dark:text-red-300",
  FAILED: "border-red-500/40 bg-red-500/10 text-red-800 dark:text-red-300",
  REJECTED: "border-border bg-muted text-muted-foreground",
  PENDING: "border-violet-500/40 bg-violet-500/10 text-violet-800 dark:text-violet-300",
};

/** Status text is always shown with colour — never colour alone (WCAG 1.4.1). */
export function FinanceStatusBadge({ status }: { status: string }) {
  const t = useTranslations("finance.statuses");
  return (
    <Badge variant="outline" className={cn("font-medium", STATUS_TONE[status])}>
      {t(status as "PAID")}
    </Badge>
  );
}

/** Debounced student search (name / student ID) for finance screens. */
export function StudentPicker({ onPick, autoFocus }: { onPick: (s: StudentListItem) => void; autoFocus?: boolean }) {
  const t = useTranslations("finance");
  const lang = useLocale();
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [timer, setTimer] = useState<ReturnType<typeof setTimeout> | null>(null);
  const res = useQuery({
    queryKey: ["student-pick", debounced],
    enabled: debounced.length >= 2,
    queryFn: () => api<Paginated<StudentListItem>>(`tenant/students${qs({ q: debounced, pageSize: 8 })}`),
  });
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
      <Input
        autoFocus={autoFocus}
        className="pl-8"
        placeholder={t("findStudent")}
        aria-label={t("findStudent")}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          if (timer) clearTimeout(timer);
          setTimer(setTimeout(() => setDebounced(e.target.value.trim()), 250));
        }}
      />
      {debounced.length >= 2 && q && (
        <ul role="listbox" className="absolute z-20 mt-1 max-h-80 w-full overflow-auto rounded-lg border bg-popover shadow-md">
          {res.isLoading && <li className="px-3 py-2 text-sm text-muted-foreground">…</li>}
          {res.data?.items.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                role="option"
                aria-selected={false}
                className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                onClick={() => {
                  onPick(s);
                  setQ("");
                  setDebounced("");
                }}
              >
                <span className="flex-1">
                  <span className="font-medium">{lang === "bn" && s.fullNameBn ? s.fullNameBn : s.fullName}</span>
                  <span className="block text-xs text-muted-foreground">
                    {s.studentNo}
                    {s.enrollment && ` · ${s.enrollment.class.name} ${s.enrollment.section.name}${s.enrollment.rollNo ? ` · #${s.enrollment.rollNo}` : ""}`}
                  </span>
                </span>
              </button>
            </li>
          ))}
          {res.data && !res.data.items.length && <li className="px-3 py-2 text-sm text-muted-foreground">—</li>}
        </ul>
      )}
    </div>
  );
}

// ── API shapes ─────────────────────────────────────────────────────────────────
export interface FeeType { id: string; institutionId: string; code: string; name: string; nameBn: string | null; category: string; frequency: string; isActive: boolean }
export interface FeeStructure {
  id: string; institutionId: string; academicYearId: string; classId: string; campusId: string | null; name: string; totalMinor: string;
  class: { id: string; code: string; name: string; nameBn: string | null }; campus: { id: string; name: string } | null; academicYear: { id: string; name: string };
  items: { id: string; feeTypeId: string; label: string; amountMinor: string; feeType: FeeType }[];
}
export interface InvoiceRow {
  id: string; number: string; status: string; issueDate: string; dueDate: string; subtotalMinor: string; discountMinor: string; paidMinor: string; dueMinor: string; note: string | null;
  student: { id: string; studentNo: string; fullName: string; fullNameBn: string | null };
}
export interface InvoiceItem {
  id: string; description: string; amountMinor: string; discountMinor: string; paidMinor: string; outstandingMinor: string;
  feeType: { code: string; name: string; nameBn: string | null; category: string };
  concessions: { id: string; type: string; amountMinor: string; reason: string; status: string; requestedAt: string; decisionNote: string | null }[];
}
export interface InvoiceDetail extends InvoiceRow {
  voidReason: string | null; voidedAt: string | null; institutionId: string;
  institution: { name: string; nameBn: string | null; addressLine: string | null; phone: string | null; eiin: string | null };
  academicYear: { name: string };
  enrollment: { rollNo: number | null; class: { name: string; nameBn: string | null }; section: { name: string } } | null;
  items: InvoiceItem[];
  allocations: { id: string; amountMinor: string; invoiceItemId: string; createdAt: string; payment: { id: string; number: string; method: string; receivedOn: string; status: string } }[];
  can: { void: boolean; requestConcession: boolean; collect: boolean };
}
export interface PaymentRow {
  id: string; number: string; method: string; status: string; amountMinor: string; receivedOn: string; reference: string | null; provider: string | null;
  student: { id: string; studentNo: string; fullName: string; fullNameBn: string | null }; receipt: { number: string } | null;
}
export interface PaymentDetail extends PaymentRow {
  payerName: string | null; note: string | null; confirmedAt: string | null; createdAt: string; providerTxnId: string | null; recordedByName: string | null; unallocatedMinor: string;
  student: PaymentRow["student"] & { enrollment: { rollNo: number | null; class: { name: string; nameBn: string | null }; section: { name: string } } | null };
  institution: { id: string; name: string; nameBn: string | null; addressLine: string | null; phone: string | null; email: string | null; eiin: string | null; logoFileId: string | null };
  allocations: { id: string; amountMinor: string; reversalId: string | null; invoice: { id: string; number: string }; invoiceItem: { description: string; feeType: { name: string; nameBn: string | null } } }[];
  receipt: { number: string; verificationCode: string; issuedAt: string; verifyUrl: string } | null;
  reversals: { id: string; type: string; amountMinor: string; reason: string; refundReference: string | null; reversedOn: string; reversedByName: string | null }[];
  targetInvoice: { id: string; number: string } | null;
  can: { reverse: boolean };
}
export interface StudentAccount {
  student: { id: string; studentNo: string; fullName: string; fullNameBn: string | null; institutionId: string; status: string; enrollment: { rollNo: number | null; class: { name: string; nameBn: string | null }; section: { name: string } } | null };
  totals: { billedMinor: string; discountMinor: string; paidMinor: string; dueMinor: string };
  openInvoices: (InvoiceRow & { items: (Omit<InvoiceItem, "concessions"> & { feeType: { code: string; name: string; nameBn: string | null } })[] })[];
  recentPayments: (PaymentRow & { createdAt: string })[];
}
export interface ConcessionRow {
  id: string; type: string; amountMinor: string; reason: string; status: string; requestedAt: string; decidedAt: string | null; decisionNote: string | null;
  requestedByName: string | null; decidedByName: string | null; canDecide: boolean;
  invoiceItem: { id: string; description: string; amountMinor: string; invoice: { id: string; number: string; status: string; student: { id: string; studentNo: string; fullName: string; fullNameBn: string | null } } };
}
