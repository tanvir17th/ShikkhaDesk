"use client";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { PAYMENT_METHOD, PAYMENT_STATUS } from "@shikkhadesk/shared";
import { Field, PageBody, PageHeader } from "@/components/app/page";
import { ServerTable, type Column } from "@/components/app/server-table";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useRouter } from "@/i18n/navigation";
import { api, qs } from "@/lib/client/api";
import { FinanceStatusBadge, Money, type PaymentRow, useMoney } from "@/lib/client/finance";
import { useUrlState } from "@/lib/client/url-state";

export function Payments() {
  const t = useTranslations("finance");
  const tc = useTranslations("common");
  const lang = useLocale();
  const router = useRouter();
  const { money } = useMoney();
  const url = useUrlState({ q: "", method: "", status: "", from: "", to: "", page: "1", size: "25" });
  const [search, setSearch] = useState(url.get("q"));
  const page = Number(url.get("page"));
  const pageSize = Number(url.get("size"));
  const query = { q: url.get("q") || undefined, method: url.get("method") || undefined, status: url.get("status") || undefined, from: url.get("from") || undefined, to: url.get("to") || undefined, page, pageSize };
  const list = useQuery({
    queryKey: ["payments", query],
    placeholderData: keepPreviousData,
    queryFn: () => api<{ total: number; confirmedTotalMinor: string; rows: PaymentRow[] }>(`tenant/finance/payments${qs(query)}`),
  });
  const name = (r: PaymentRow) => (lang === "bn" && r.student.fullNameBn ? r.student.fullNameBn : r.student.fullName);

  const columns: Column<PaymentRow>[] = [
    { key: "date", header: t("receivedOn"), cell: (r) => <span className="num">{r.receivedOn}</span> },
    { key: "receipt", header: t("receiptNo"), cell: (r) => <span className="font-mono text-xs">{r.receipt?.number ?? r.number}</span> },
    { key: "student", header: t("student"), cell: (r) => <span><span className="font-medium">{name(r)}</span> <span className="text-xs text-muted-foreground">{r.student.studentNo}</span></span> },
    { key: "method", header: t("method"), cell: (r) => t(`methods.${r.method}` as "methods.CASH") },
    { key: "ref", header: tc("reference"), cell: (r) => <span className="font-mono text-xs text-muted-foreground">{r.reference ?? ""}</span>, hideBelow: "lg" },
    { key: "amount", header: t("amount"), numeric: true, cell: (r) => <Money minor={r.amountMinor} className={r.status === "REVERSED" ? "line-through text-muted-foreground" : "font-medium"} /> },
    { key: "status", header: tc("status"), cell: (r) => <FinanceStatusBadge status={r.status} /> },
  ];

  return (
    <>
      <PageHeader title={t("paymentsTitle")} description={list.data ? t("confirmedTotal", { amount: money(list.data.confirmedTotalMinor) }) : undefined} />
      <PageBody>
        <div className="flex flex-wrap items-end gap-2">
          <form className="min-w-56 flex-1" onSubmit={(e) => (e.preventDefault(), url.set({ q: search }))}>
            <Input type="search" placeholder={`${tc("search")}: ${t("paymentNo")}, ${t("student")}, ${tc("reference")}`} aria-label={tc("search")} value={search} onChange={(e) => setSearch(e.target.value)} onBlur={() => url.set({ q: search })} />
          </form>
          <Field id="pf-from" label={t("from")}><Input id="pf-from" type="date" value={url.get("from")} onChange={(e) => url.set({ from: e.target.value })} /></Field>
          <Field id="pf-to" label={t("to")}><Input id="pf-to" type="date" value={url.get("to")} onChange={(e) => url.set({ to: e.target.value })} /></Field>
          <Select value={url.get("method") || "all"} onValueChange={(v) => url.set({ method: v === "all" ? "" : v })}>
            <SelectTrigger className="w-40" aria-label={t("method")}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("method")}: {tc("all")}</SelectItem>
              {PAYMENT_METHOD.map((m) => <SelectItem key={m} value={m}>{t(`methods.${m}`)}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={url.get("status") || "all"} onValueChange={(v) => url.set({ status: v === "all" ? "" : v })}>
            <SelectTrigger className="w-36" aria-label={tc("status")}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tc("status")}: {tc("all")}</SelectItem>
              {PAYMENT_STATUS.map((s) => <SelectItem key={s} value={s}>{t(`statuses.${s}`)}</SelectItem>)}
            </SelectContent>
          </Select>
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
            onRowClick={(r) => router.push(`/finance/payments/${r.id}`)}
            empty={t("noPaymentsFound")}
            renderCard={(r) => (
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{name(r)}</span>
                  <span className="ml-auto"><FinanceStatusBadge status={r.status} /></span>
                </div>
                <div className="flex justify-between text-sm text-muted-foreground">
                  <span>{r.receivedOn} · {t(`methods.${r.method}` as "methods.CASH")}</span>
                  <Money minor={r.amountMinor} className="font-semibold text-foreground" />
                </div>
              </div>
            )}
          />
        </div>
      </PageBody>
    </>
  );
}
