"use client";

import { useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { INVOICE_STATUS, parseMoneyToMinor } from "@shikkhadesk/shared";
import { Field, PageBody, PageHeader, toastError } from "@/components/app/page";
import { ServerTable, type Column } from "@/components/app/server-table";
import { FormDialog } from "@/components/app/simple-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useRouter } from "@/i18n/navigation";
import { api, qs } from "@/lib/client/api";
import { FinanceStatusBadge, type FeeType, type InvoiceRow, Money, StudentPicker, useMoney } from "@/lib/client/finance";
import { localName } from "@/lib/client/refs";
import { useCan, useInstitutionId } from "@/lib/client/session";
import { useToday } from "@/lib/client/today";
import type { StudentListItem } from "@/lib/client/types";
import { useUrlState } from "@/lib/client/url-state";

export function Invoices() {
  const t = useTranslations("finance");
  const tc = useTranslations("common");
  const lang = useLocale();
  const router = useRouter();
  const can = useCan();
  const url = useUrlState({ q: "", status: "", overdue: "", page: "1", size: "25" });
  const [search, setSearch] = useState(url.get("q"));
  const page = Number(url.get("page"));
  const pageSize = Number(url.get("size"));
  const query = { q: url.get("q") || undefined, status: url.get("status") || undefined, overdue: url.get("overdue") || undefined, page, pageSize };
  const list = useQuery({
    queryKey: ["invoices", query],
    placeholderData: keepPreviousData,
    queryFn: () => api<{ total: number; rows: InvoiceRow[] }>(`tenant/finance/invoices${qs(query)}`),
  });
  const name = (r: InvoiceRow) => (lang === "bn" && r.student.fullNameBn ? r.student.fullNameBn : r.student.fullName);

  const columns: Column<InvoiceRow>[] = [
    { key: "number", header: t("invoiceNo"), cell: (r) => <span className="font-mono text-xs">{r.number}</span> },
    { key: "student", header: t("student"), cell: (r) => <span><span className="font-medium">{name(r)}</span> <span className="text-xs text-muted-foreground">{r.student.studentNo}</span></span> },
    { key: "note", header: t("note"), cell: (r) => <span className="text-muted-foreground">{r.note}</span>, hideBelow: "lg" },
    { key: "due", header: t("dueDate"), cell: (r) => <span className="num">{r.dueDate}</span> },
    { key: "total", header: t("net"), numeric: true, cell: (r) => <Money minor={(BigInt(r.subtotalMinor) - BigInt(r.discountMinor)).toString()} /> },
    { key: "paid", header: t("paid"), numeric: true, cell: (r) => <Money minor={r.paidMinor} />, hideBelow: "lg" },
    { key: "dueAmt", header: t("due"), numeric: true, cell: (r) => <Money minor={r.dueMinor} className="font-semibold" /> },
    { key: "status", header: tc("status"), cell: (r) => <FinanceStatusBadge status={r.status} /> },
  ];

  return (
    <>
      <PageHeader title={t("invoicesTitle")} actions={can("invoice.manage") && <ManualInvoiceDialog />} />
      <PageBody>
        <div className="flex flex-wrap items-center gap-2">
          <form className="flex-1" onSubmit={(e) => (e.preventDefault(), url.set({ q: search }))}>
            <Input type="search" placeholder={`${tc("search")}: ${t("invoiceNo")}, ${t("student")}`} aria-label={tc("search")} value={search} onChange={(e) => setSearch(e.target.value)} onBlur={() => url.set({ q: search })} className="max-w-sm" />
          </form>
          <Select value={url.get("status") || "all"} onValueChange={(v) => url.set({ status: v === "all" ? "" : v })}>
            <SelectTrigger className="w-40" aria-label={tc("status")}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tc("all")}</SelectItem>
              {INVOICE_STATUS.map((s) => <SelectItem key={s} value={s}>{t(`statuses.${s}`)}</SelectItem>)}
            </SelectContent>
          </Select>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={url.get("overdue") === "true"} onCheckedChange={(c) => url.set({ overdue: c ? "true" : "" })} />
            {t("overdueOnly")}
          </label>
        </div>
        <div className="overflow-hidden rounded-xl border bg-card">
          <ServerTable
            columns={columns}
            rows={list.data?.rows}
            rowKey={(r) => r.id}
            total={list.data?.total ?? 0}
            page={page}
            pageSize={pageSize}
            onPage={(p) => url.set({ page: String(p) }, false)}
            onPageSize={(n) => url.set({ size: String(n) })}
            loading={list.isFetching}
            error={list.error}
            onRetry={() => list.refetch()}
            onRowClick={(r) => router.push(`/finance/invoices/${r.id}`)}
            empty={t("noInvoices")}
            renderCard={(r) => (
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{name(r)}</span>
                  <span className="ml-auto"><FinanceStatusBadge status={r.status} /></span>
                </div>
                <div className="flex justify-between text-sm text-muted-foreground">
                  <span className="font-mono text-xs">{r.number} · {r.dueDate}</span>
                  <Money minor={r.dueMinor} className="font-semibold text-foreground" />
                </div>
              </div>
            )}
          />
        </div>
      </PageBody>
    </>
  );
}

function ManualInvoiceDialog() {
  const t = useTranslations("finance");
  const tc = useTranslations("common");
  const lang = useLocale();
  const qc = useQueryClient();
  const router = useRouter();
  const today = useToday();
  const { institution } = useInstitutionId();
  const { money } = useMoney();
  const types = useQuery({ queryKey: ["fee-types", institution?.id], enabled: !!institution, queryFn: () => api<FeeType[]>(`tenant/finance/fee-types${qs({ institutionId: institution!.id })}`) });
  const active = types.data?.filter((x) => x.isActive) ?? [];
  const [student, setStudent] = useState<StudentListItem | null>(null);
  const [v, setV] = useState({ issueDate: "", dueDate: "", note: "" });
  const [lines, setLines] = useState([{ feeTypeId: "", description: "", amount: "" }]);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const parsed = lines.map((l) => parseMoneyToMinor(l.amount));

  const submit = async () => {
    if (!student) return setError(t("pickStudent")), false;
    if (parsed.some((x) => x == null || x <= 0n) || lines.some((l) => !(l.feeTypeId || active[0]) || !l.description.trim())) return setError(t("badAmount")), false;
    setPending(true);
    try {
      const r = await api<{ id: string }>("tenant/finance/invoices", {
        method: "POST",
        body: {
          studentId: student.id, issueDate: v.issueDate || today, dueDate: v.dueDate || v.issueDate || today, note: v.note || null,
          items: lines.map((l, i) => ({ feeTypeId: l.feeTypeId || active[0]!.id, description: l.description, amountMinor: parsed[i]!.toString() })),
        },
      });
      void qc.invalidateQueries({ queryKey: ["invoices"] });
      router.push(`/finance/invoices/${r.id}`);
      return true;
    } catch (e) {
      toastError(e);
      return false;
    } finally {
      setPending(false);
    }
  };

  return (
    <FormDialog wide trigger={<Button size="sm"><Plus /> {t("newInvoice")}</Button>} title={t("newInvoice")} onSubmit={submit} pending={pending}>
      {student ? (
        <div className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
          <span className="flex-1 font-medium">{lang === "bn" && student.fullNameBn ? student.fullNameBn : student.fullName} <span className="text-muted-foreground">{student.studentNo}</span></span>
          <Button type="button" variant="ghost" size="sm" onClick={() => setStudent(null)}>{tc("edit")}</Button>
        </div>
      ) : (
        <StudentPicker onPick={setStudent} />
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field id="mi-issue" label={t("issueDate")}><Input id="mi-issue" type="date" value={v.issueDate || today} onChange={(e) => setV({ ...v, issueDate: e.target.value })} /></Field>
        <Field id="mi-due" label={t("dueDate")}><Input id="mi-due" type="date" value={v.dueDate || v.issueDate || today} onChange={(e) => setV({ ...v, dueDate: e.target.value })} /></Field>
        <Field id="mi-note" label={t("note")}><Input id="mi-note" value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} /></Field>
      </div>
      <div className="space-y-2">
        {lines.map((l, i) => (
          <div key={i} className="grid grid-cols-[1fr_1.4fr_8rem_auto] items-end gap-2">
            <Field id={`mi-t-${i}`} label={i === 0 ? t("feeType") : ""}>
              <Select value={l.feeTypeId || active[0]?.id || ""} onValueChange={(x) => setLines(lines.map((y, j) => (j === i ? { ...y, feeTypeId: x } : y)))}>
                <SelectTrigger id={`mi-t-${i}`} className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{active.map((f) => <SelectItem key={f.id} value={f.id}>{localName(lang, f)}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field id={`mi-d-${i}`} label={i === 0 ? t("line") : ""}><Input id={`mi-d-${i}`} value={l.description} onChange={(e) => setLines(lines.map((y, j) => (j === i ? { ...y, description: e.target.value } : y)))} /></Field>
            <Field id={`mi-a-${i}`} label={i === 0 ? t("amountTk") : ""}><Input id={`mi-a-${i}`} inputMode="decimal" className="num text-right" value={l.amount} onChange={(e) => setLines(lines.map((y, j) => (j === i ? { ...y, amount: e.target.value } : y)))} /></Field>
            <Button type="button" variant="ghost" size="icon" aria-label={tc("cancel")} disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 /></Button>
          </div>
        ))}
        <div className="flex items-center justify-between">
          <Button type="button" size="sm" variant="outline" onClick={() => setLines([...lines, { feeTypeId: "", description: "", amount: "" }])}><Plus /> {t("addLine")}</Button>
          <span className="text-sm">{t("total")}: <strong className="num">{money(parsed.reduce<bigint>((s, x) => s + (x ?? 0n), 0n))}</strong></span>
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </FormDialog>
  );
}
