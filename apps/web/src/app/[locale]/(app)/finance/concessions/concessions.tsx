"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { CONCESSION_STATUS } from "@shikkhadesk/shared";
import { EmptyBlock, ErrorBlock, Field, LoadingBlock, PageBody, PageHeader, toastError } from "@/components/app/page";
import { FormDialog } from "@/components/app/simple-dialog";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Link } from "@/i18n/navigation";
import { api, qs } from "@/lib/client/api";
import { type ConcessionRow, FinanceStatusBadge, Money, useMoney } from "@/lib/client/finance";
import { useCan } from "@/lib/client/session";
import { useUrlState } from "@/lib/client/url-state";

/** FR-063: request → approve/reject by a different person (separation of duties). */
export function Concessions() {
  const t = useTranslations("finance");
  const tc = useTranslations("common");
  const lang = useLocale();
  const can = useCan();
  const url = useUrlState({ status: "PENDING" });
  const status = url.get("status");
  const q = useQuery({ queryKey: ["concessions", status], queryFn: () => api<ConcessionRow[]>(`tenant/finance/concessions${qs({ status: status === "ALL" ? undefined : status })}`) });

  return (
    <>
      <PageHeader title={t("concessionsTitle")} description={can("concession.approve") ? t("sodHint") : t("concessionHint")} />
      <PageBody>
        <Tabs value={status} onValueChange={(v) => url.set({ status: v })}>
          <TabsList>
            {[...CONCESSION_STATUS, "ALL"].map((s) => (
              <TabsTrigger key={s} value={s}>{s === "ALL" ? tc("all") : t(`statuses.${s}` as "statuses.PENDING")}</TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="overflow-hidden rounded-xl border bg-card">
          {q.isLoading ? <LoadingBlock /> : q.error ? <ErrorBlock error={q.error} onRetry={() => q.refetch()} /> : !q.data?.length ? (
            <EmptyBlock>{t("noConcessions")}</EmptyBlock>
          ) : (
            <ul className="divide-y">
              {q.data.map((c) => {
                const st = c.invoiceItem.invoice.student;
                return (
                  <li key={c.id} className="flex flex-wrap items-start gap-3 px-4 py-3 text-sm">
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="flex flex-wrap items-center gap-2">
                        <FinanceStatusBadge status={c.status} />
                        <span className="font-medium">{t(`concessionTypes.${c.type}` as "concessionTypes.DISCOUNT")}</span>
                        <Money minor={c.amountMinor} className="font-semibold" />
                        <span className="text-muted-foreground">·</span>
                        <span>{lang === "bn" && st.fullNameBn ? st.fullNameBn : st.fullName} <span className="text-xs text-muted-foreground">{st.studentNo}</span></span>
                      </p>
                      <p className="text-muted-foreground">
                        <Link className="font-mono text-xs text-primary underline-offset-4 hover:underline" href={`/finance/invoices/${c.invoiceItem.invoice.id}`}>{c.invoiceItem.invoice.number}</Link>
                        {" · "}{c.invoiceItem.description} (<Money minor={c.invoiceItem.amountMinor} />)
                      </p>
                      <p>“{c.reason}”</p>
                      <p className="text-xs text-muted-foreground">
                        {t("requestedBy")}: {c.requestedByName ?? "—"} · {c.requestedAt.slice(0, 10)}
                        {c.decidedByName && ` · ${t("decidedBy")}: ${c.decidedByName}${c.decisionNote ? ` — ${c.decisionNote}` : ""}`}
                      </p>
                    </div>
                    {c.canDecide && (
                      <div className="flex gap-2">
                        <DecideDialog row={c} decision="REJECTED" />
                        <DecideDialog row={c} decision="APPROVED" />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </PageBody>
    </>
  );
}

function DecideDialog({ row, decision }: { row: ConcessionRow; decision: "APPROVED" | "REJECTED" }) {
  const t = useTranslations("finance");
  const lang = useLocale();
  const qc = useQueryClient();
  const { money } = useMoney();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const st = row.invoiceItem.invoice.student;
  const submit = async () => {
    if (note.trim().length < 3) return setError(t("reasonHint")), false;
    setPending(true);
    try {
      await api(`tenant/finance/concessions/${row.id}/decision`, { method: "POST", body: { decision, note } });
      void qc.invalidateQueries({ queryKey: ["concessions"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
      return true;
    } catch (e) {
      toastError(e);
      return false;
    } finally {
      setPending(false);
    }
  };
  return (
    <FormDialog
      trigger={<Button size="sm" variant={decision === "APPROVED" ? "default" : "outline"}>{decision === "APPROVED" ? t("approve") : t("reject")}</Button>}
      title={t("decideTitle", { type: t(`concessionTypes.${row.type}` as "concessionTypes.DISCOUNT"), amount: money(row.amountMinor), student: lang === "bn" && st.fullNameBn ? st.fullNameBn : st.fullName })}
      description={`“${row.reason}”`}
      submitLabel={decision === "APPROVED" ? t("approve") : t("reject")}
      onSubmit={submit}
      pending={pending}
    >
      <Field id={`dn-${row.id}`} label={t("decisionNote")} error={error} required>
        <Textarea id={`dn-${row.id}`} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </FormDialog>
  );
}
