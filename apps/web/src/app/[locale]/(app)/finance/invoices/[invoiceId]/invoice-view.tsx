"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Ban, BadgePercent, HandCoins, Printer } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { CONCESSION_TYPE, parseMoneyToMinor } from "@shikkhadesk/shared";
import { ErrorBlock, Field, LoadingBlock, PageBody, PageHeader, Section, toastError } from "@/components/app/page";
import { FormDialog } from "@/components/app/simple-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/client/api";
import { FinanceStatusBadge, type InvoiceDetail, Money, useMoney } from "@/lib/client/finance";

export function InvoiceView({ invoiceId }: { invoiceId: string }) {
  const t = useTranslations("finance");
  const tc = useTranslations("common");
  const lang = useLocale();
  const q = useQuery({ queryKey: ["invoice", invoiceId], queryFn: () => api<InvoiceDetail>(`tenant/finance/invoices/${invoiceId}`) });
  if (q.isLoading) return <LoadingBlock rows={10} />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const name = lang === "bn" && d.student.fullNameBn ? d.student.fullNameBn : d.student.fullName;

  return (
    <>
      <PageHeader
        title={`${t("invoice")} ${d.number}`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <FinanceStatusBadge status={d.status} />
            <span>{name} · {d.student.studentNo}{d.enrollment && ` · ${d.enrollment.class.name} ${d.enrollment.section.name}`}</span>
          </span>
        }
        actions={
          <>
            <Button variant="ghost" size="sm" asChild className="print:hidden"><Link href="/finance/invoices"><ArrowLeft /> {tc("back")}</Link></Button>
            <Button variant="outline" size="sm" className="print:hidden" onClick={() => window.print()}><Printer /> {t("printInvoice")}</Button>
            {d.can.requestConcession && <ConcessionDialog invoice={d} />}
            {d.can.void && <VoidDialog invoice={d} />}
            {d.can.collect && (
              <Button size="sm" asChild className="print:hidden"><Link href={`/finance/collect?student=${d.student.id}`}><HandCoins /> {t("collect")}</Link></Button>
            )}
          </>
        }
      />
      <PageBody>
        {d.status === "VOID" && d.voidReason && (
          <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">{t("voidedBecause", { reason: d.voidReason })}</p>
        )}
        <div className="grid gap-3 sm:grid-cols-4">
          {[
            [t("billed"), d.subtotalMinor],
            [t("discount"), d.discountMinor],
            [t("paid"), d.paidMinor],
            [t("due"), d.dueMinor],
          ].map(([label, v]) => (
            <div key={label} className="rounded-xl border bg-card p-3">
              <p className="text-xs text-muted-foreground">{label}</p>
              <Money minor={v} className="text-lg font-semibold" />
            </div>
          ))}
        </div>
        <Section title={`${t("issueDate")} ${d.issueDate} · ${t("dueDate")} ${d.dueDate}${d.note ? ` · ${d.note}` : ""}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-muted text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 text-left font-semibold">{t("line")}</th>
                  <th className="px-4 py-2 text-right font-semibold">{t("amount")}</th>
                  <th className="px-4 py-2 text-right font-semibold">{t("discount")}</th>
                  <th className="px-4 py-2 text-right font-semibold">{t("paid")}</th>
                  <th className="px-4 py-2 text-right font-semibold">{t("due")}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {d.items.map((i) => (
                  <tr key={i.id} className="align-top">
                    <td className="px-4 py-2">
                      {i.description}
                      <span className="block text-xs text-muted-foreground">{lang === "bn" && i.feeType.nameBn ? i.feeType.nameBn : i.feeType.name}</span>
                      {i.concessions.map((c) => (
                        <span key={c.id} className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                          <FinanceStatusBadge status={c.status} />
                          {t(`concessionTypes.${c.type}` as "concessionTypes.DISCOUNT")} <Money minor={c.amountMinor} /> — <span className="text-muted-foreground">{c.reason}</span>
                        </span>
                      ))}
                    </td>
                    <td className="px-4 py-2 text-right"><Money minor={i.amountMinor} /></td>
                    <td className="px-4 py-2 text-right"><Money minor={i.discountMinor} /></td>
                    <td className="px-4 py-2 text-right"><Money minor={i.paidMinor} /></td>
                    <td className="px-4 py-2 text-right font-semibold"><Money minor={d.status === "VOID" ? "0" : i.outstandingMinor} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
        <Section title={t("history")}>
          {!d.allocations.length ? (
            <p className="p-6 text-center text-sm text-muted-foreground">{t("noPayments")}</p>
          ) : (
            <ul className="divide-y text-sm">
              {d.allocations.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-2">
                  <Link className="font-mono text-xs text-primary underline-offset-4 hover:underline" href={`/finance/payments/${a.payment.id}`}>{a.payment.number}</Link>
                  <span className="text-muted-foreground">{a.payment.receivedOn} · {t(`methods.${a.payment.method}` as "methods.CASH")}</span>
                  {BigInt(a.amountMinor) < 0n && <FinanceStatusBadge status="REVERSED" />}
                  <Money minor={a.amountMinor} className="ml-auto font-medium" />
                </li>
              ))}
            </ul>
          )}
        </Section>
      </PageBody>
    </>
  );
}

function VoidDialog({ invoice }: { invoice: InvoiceDetail }) {
  const t = useTranslations("finance");
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const submit = async () => {
    if (reason.trim().length < 10) return setError(t("reasonHint")), false;
    setPending(true);
    try {
      await api(`tenant/finance/invoices/${invoice.id}/void`, { method: "POST", body: { reason } });
      void qc.invalidateQueries({ queryKey: ["invoice", invoice.id] });
      void qc.invalidateQueries({ queryKey: ["invoices"] });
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
      trigger={<Button variant="outline" size="sm" className="print:hidden"><Ban /> {t("void")}</Button>}
      title={t("voidTitle", { number: invoice.number })}
      description={t("voidHint")}
      submitLabel={t("void")}
      onSubmit={submit}
      pending={pending}
    >
      <Field id="void-reason" label={t("reason")} hint={t("reasonHint")} error={error} required>
        <Textarea id="void-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </FormDialog>
  );
}

function ConcessionDialog({ invoice }: { invoice: InvoiceDetail }) {
  const t = useTranslations("finance");
  const qc = useQueryClient();
  const { money } = useMoney();
  const open = invoice.items.filter((i) => BigInt(i.outstandingMinor) > 0n);
  const [v, setV] = useState({ invoiceItemId: open[0]?.id ?? "", type: "DISCOUNT", amount: "", reason: "" });
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  if (!open.length) return null;
  const item = open.find((i) => i.id === v.invoiceItemId);
  const submit = async () => {
    const minor = parseMoneyToMinor(v.amount);
    if (minor == null || minor <= 0n) return setError(t("badAmount")), false;
    if (v.reason.trim().length < 10) return setError(t("reasonHint")), false;
    setPending(true);
    try {
      await api("tenant/finance/concessions", { method: "POST", body: { invoiceItemId: v.invoiceItemId, type: v.type, amountMinor: minor.toString(), reason: v.reason } });
      void qc.invalidateQueries({ queryKey: ["invoice", invoice.id] });
      void qc.invalidateQueries({ queryKey: ["concessions"] });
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
      trigger={<Button variant="outline" size="sm" className="print:hidden"><BadgePercent /> {t("requestConcession")}</Button>}
      title={t("requestConcession")}
      description={t("concessionHint")}
      onSubmit={submit}
      pending={pending}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="c-item" label={t("line")} className="sm:col-span-2">
          <Select value={v.invoiceItemId} onValueChange={(x) => setV({ ...v, invoiceItemId: x })}>
            <SelectTrigger id="c-item" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{open.map((i) => <SelectItem key={i.id} value={i.id}>{i.description} — {money(i.outstandingMinor)}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        <Field id="c-type" label={t("type")}>
          <Select value={v.type} onValueChange={(x) => setV({ ...v, type: x })}>
            <SelectTrigger id="c-type" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{CONCESSION_TYPE.map((c) => <SelectItem key={c} value={c}>{t(`concessionTypes.${c}`)}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        <Field id="c-amt" label={t("amountTk")} hint={item ? `≤ ${money(item.outstandingMinor)}` : undefined}>
          <Input id="c-amt" inputMode="decimal" className="num text-right" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} />
        </Field>
        <Field id="c-reason" label={t("reason")} hint={t("reasonHint")} className="sm:col-span-2" required>
          <Textarea id="c-reason" value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} />
        </Field>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </FormDialog>
  );
}
