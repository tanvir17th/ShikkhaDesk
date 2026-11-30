"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, ArrowLeft, CheckCircle2, Loader2, Printer, Undo2, XCircle } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { ErrorBlock, Field, LoadingBlock, toastError } from "@/components/app/page";
import { PdfButton } from "@/components/app/pdf-button";
import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/client/api";
import { FinanceStatusBadge, Money, type PaymentDetail, useMoney } from "@/lib/client/finance";
import { fileUrl } from "@/lib/client/upload";
import { cn } from "@/lib/utils";

/** FR-066 printable money receipt (always light on paper) + FR-067 reversal. */
export function PaymentView({ paymentId, portal }: { paymentId: string; portal?: boolean }) {
  const t = useTranslations("finance");
  const tc = useTranslations("common");
  const lang = useLocale();
  const params = useSearchParams();
  const fromGateway = params.get("gateway") === "return";
  const q = useQuery({
    queryKey: ["payment", paymentId, portal],
    // Portal users read through the linked-student endpoint; staff through finance.
    queryFn: () => api<PaymentDetail>(portal ? `tenant/portal/receipts/${paymentId}` : `tenant/finance/payments/${paymentId}`),
    // After a gateway redirect the webhook may land a moment later — poll while pending.
    refetchInterval: (query) => (query.state.data?.status === "PENDING" ? 2_000 : false),
  });
  const logo = useQuery({
    queryKey: ["receipt-logo", q.data?.institution.logoFileId],
    enabled: !!q.data?.institution.logoFileId,
    queryFn: () => fileUrl(q.data!.institution.logoFileId!),
    staleTime: 90_000,
  });

  if (q.isLoading) return <LoadingBlock rows={12} />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const bn = lang === "bn";
  const reversed = d.status === "REVERSED";
  const positive = d.allocations.filter((a) => BigInt(a.amountMinor) > 0n);

  return (
    <div className="px-4 py-6 lg:px-8 print:p-0">
      <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
        <Button variant="ghost" size="sm" asChild><Link href={portal ? "/portal/fees" : "/finance/payments"}><ArrowLeft /> {tc("back")}</Link></Button>
        <FinanceStatusBadge status={d.status} />
        <span className="ml-auto flex gap-2">
          {!portal && d.can.reverse && <ReverseDialog payment={d} />}
          {d.receipt && <Button size="sm" variant="outline" onClick={() => window.print()}><Printer /> {t("printReceipt")}</Button>}
          {d.receipt && (
            <PdfButton
              path={portal ? `tenant/portal/receipts/${paymentId}/receipt.pdf` : `tenant/finance/payments/${paymentId}/receipt.pdf`}
              fileName={`receipt-${d.receipt.number}.pdf`}
              label={t("downloadPdf")}
            />
          )}
        </span>
      </div>

      {(fromGateway || d.method === "ONLINE_GATEWAY") && (
        <GatewayBanner status={d.status} />
      )}

      {d.reversals.map((r) => (
        <p key={r.id} className="mx-auto mb-4 flex max-w-[210mm] items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/5 px-4 py-3 text-sm print:hidden">
          <Undo2 className="mt-0.5 size-4 shrink-0 text-red-600" />
          <span>
            {t("reversedBy", { type: r.type === "REFUND" ? t("typeRefund") : t("typeReversal"), name: r.reversedByName ?? "—", date: r.reversedOn, reason: r.reason })}
            {r.refundReference && <span className="font-mono"> · {r.refundReference}</span>}
          </span>
        </p>
      ))}

      {d.receipt ? (
        <article
          // Paper is always light: `.light` re-declares the light tokens for this subtree.
          className="light relative mx-auto max-w-[210mm] bg-card p-8 text-foreground shadow-sm ring-1 ring-border print:max-w-none print:p-0 print:shadow-none print:ring-0"
          aria-label={t("moneyReceipt")}
        >
          {reversed && (
            <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <span className="-rotate-12 rounded-md border-4 border-red-600/60 px-6 py-2 text-3xl font-bold tracking-widest text-red-600/60 uppercase">{t("statuses.REVERSED")}</span>
            </div>
          )}
          <header className="flex items-start gap-4 border-b pb-4">
            {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL; nothing to optimise */}
            {logo.data ? <img src={logo.data} alt="" className="size-14 rounded object-contain" /> : <LogoMark className="size-12" />}
            <div className="flex-1">
              <h1 className="text-lg font-semibold">{bn && d.institution.nameBn ? d.institution.nameBn : d.institution.name}</h1>
              <p className="text-xs text-muted-foreground">
                {[d.institution.addressLine, d.institution.phone, d.institution.eiin && `EIIN ${d.institution.eiin}`].filter(Boolean).join(" · ")}
              </p>
            </div>
            <div className="text-right">
              <p className="text-sm font-semibold tracking-wide uppercase">{t("moneyReceipt")}</p>
              <p className="font-mono text-sm">{d.receipt.number}</p>
              <p className="num text-xs text-muted-foreground">{d.receivedOn}</p>
            </div>
          </header>

          <dl className="grid grid-cols-2 gap-x-8 gap-y-2 py-4 text-sm sm:grid-cols-4">
            <div className="col-span-2"><dt className="text-xs text-muted-foreground">{t("receivedFrom")}</dt><dd className="font-medium">{bn && d.student.fullNameBn ? d.student.fullNameBn : d.student.fullName}{d.payerName && <span className="text-muted-foreground"> ({d.payerName})</span>}</dd></div>
            <div><dt className="text-xs text-muted-foreground">{t("student")}</dt><dd className="font-mono">{d.student.studentNo}</dd></div>
            <div>
              <dt className="text-xs text-muted-foreground">{t("class")}</dt>
              <dd>{d.student.enrollment ? `${bn && d.student.enrollment.class.nameBn ? d.student.enrollment.class.nameBn : d.student.enrollment.class.name} ${d.student.enrollment.section.name}${d.student.enrollment.rollNo ? ` · #${d.student.enrollment.rollNo}` : ""}` : "—"}</dd>
            </div>
            <div><dt className="text-xs text-muted-foreground">{t("method")}</dt><dd>{t(`methods.${d.method}` as "methods.CASH")}</dd></div>
            <div><dt className="text-xs text-muted-foreground">{tc("reference")}</dt><dd className="font-mono">{d.reference ?? d.providerTxnId ?? "—"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">{t("paymentNo")}</dt><dd className="font-mono">{d.number}</dd></div>
            <div><dt className="text-xs text-muted-foreground">{t("recordedBy")}</dt><dd>{d.method === "ONLINE_GATEWAY" ? `${t("methods.ONLINE_GATEWAY")} (${d.provider})` : (d.recordedByName ?? "—")}</dd></div>
          </dl>

          <table className="w-full border-y text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="py-2 text-left font-semibold">{t("invoiceNo")}</th>
                <th className="py-2 text-left font-semibold">{t("line")}</th>
                <th className="py-2 text-right font-semibold">{t("amount")}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {positive.map((a) => (
                <tr key={a.id}>
                  <td className="py-1.5 font-mono text-xs">{a.invoice.number}</td>
                  <td className="py-1.5">{a.invoiceItem.description}</td>
                  <td className="py-1.5 text-right"><Money minor={a.amountMinor} /></td>
                </tr>
              ))}
              {BigInt(d.unallocatedMinor) > 0n && (
                <tr>
                  <td />
                  <td className="py-1.5 text-muted-foreground">{t("unallocated")}</td>
                  <td className="py-1.5 text-right"><Money minor={d.unallocatedMinor} /></td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="border-t-2">
                <td colSpan={2} className="py-2 text-right font-semibold">{t("total")}</td>
                <td className="py-2 text-right text-base font-bold"><Money minor={d.amountMinor} /></td>
              </tr>
            </tfoot>
          </table>

          <footer className="mt-10 flex items-end justify-between gap-6 text-xs">
            <div className="space-y-1">
              <p className="text-muted-foreground">{t("verificationCode")}</p>
              <p className="font-mono text-base font-semibold tracking-widest">{d.receipt.verificationCode.replace(/(.{4})(?=.)/g, "$1 ")}</p>
              <p className="text-muted-foreground">{t("verifyAt", { url: d.receipt.verifyUrl.replace(/^https?:\/\//, "") })}</p>
            </div>
            <div className="w-48 border-t pt-1 text-center text-muted-foreground">{t("authorised")}</div>
          </footer>
          {reversed && <p className="mt-4 text-center text-xs font-semibold text-red-700">{t("reversedStamp")}</p>}
        </article>
      ) : (
        <div className="mx-auto max-w-xl rounded-xl border bg-card p-6 text-sm">
          <p className="font-mono">{d.number}</p>
          <p className="mt-1"><Money minor={d.amountMinor} className="text-lg font-semibold" /></p>
          {d.targetInvoice && <p className="mt-2 text-muted-foreground"><Link className="underline" href={`/finance/invoices/${d.targetInvoice.id}`}>{d.targetInvoice.number}</Link></p>}
        </div>
      )}
    </div>
  );
}

function GatewayBanner({ status }: { status: string }) {
  const t = useTranslations("finance");
  const tone =
    status === "CONFIRMED" ? { icon: CheckCircle2, cls: "border-emerald-500/30 bg-emerald-500/5", text: t("gatewayConfirmed") }
    : status === "PENDING" ? { icon: Loader2, cls: "border-violet-500/30 bg-violet-500/5", text: t("gatewayPending") }
    : status === "FAILED" ? { icon: XCircle, cls: "border-red-500/30 bg-red-500/5", text: t("gatewayFailed") }
    : null;
  if (!tone) return null;
  const Icon = tone.icon;
  return (
    <p role="status" className={cn("mx-auto mb-4 flex max-w-[210mm] items-center gap-2 rounded-lg border px-4 py-3 text-sm print:hidden", tone.cls)}>
      <Icon className={cn("size-4 shrink-0", status === "PENDING" && "animate-spin")} /> {tone.text}
    </p>
  );
}

function ReverseDialog({ payment }: { payment: PaymentDetail }) {
  const t = useTranslations("finance");
  const tc = useTranslations("common");
  const qc = useQueryClient();
  const { money } = useMoney();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ type: "REVERSAL", reason: "", refundReference: "" });
  const [key, setKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (v.reason.trim().length < 10) return setError(t("reasonHint"));
    if (v.type === "REFUND" && !v.refundReference.trim()) return setError(t("refRequired"));
    const k = key ?? crypto.randomUUID();
    setKey(k);
    setPending(true);
    try {
      await api(`tenant/finance/payments/${payment.id}/reverse`, { method: "POST", body: { idempotencyKey: k, type: v.type, reason: v.reason, refundReference: v.refundReference || null } });
      void qc.invalidateQueries({ queryKey: ["payment", payment.id] });
      void qc.invalidateQueries({ queryKey: ["payments"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
      setOpen(false);
    } catch (err) {
      toastError(err);
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="border-red-500/40 text-red-700 hover:bg-red-500/10 dark:text-red-400"><Undo2 /> {t("reverse")}</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><AlertTriangle className="size-5 text-red-600" /> {t("reverseTitle", { number: payment.number })}</DialogTitle>
          <DialogDescription asChild>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              <li>{t("reverseImpact1", { amount: money(payment.amountMinor) })}</li>
              <li>{t("reverseImpact2")}</li>
              <li>{t("reverseImpact3")}</li>
            </ul>
          </DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={submit} className="space-y-4">
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t("reversalType")}</legend>
            <RadioGroup value={v.type} onValueChange={(x) => (setKey(null), setV({ ...v, type: x }))}>
              <label className="flex items-center gap-2 text-sm"><RadioGroupItem value="REVERSAL" /> {t("typeReversal")}</label>
              <label className="flex items-center gap-2 text-sm"><RadioGroupItem value="REFUND" /> {t("typeRefund")}</label>
            </RadioGroup>
          </fieldset>
          {v.type === "REFUND" && (
            <Field id="r-ref" label={t("refundReference")} required>
              <Input id="r-ref" value={v.refundReference} onChange={(e) => (setKey(null), setV({ ...v, refundReference: e.target.value }))} />
            </Field>
          )}
          <Field id="r-reason" label={t("reason")} hint={t("reasonHint")} error={error} required>
            <Textarea id="r-reason" value={v.reason} onChange={(e) => (setKey(null), setV({ ...v, reason: e.target.value }))} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>{tc("cancel")}</Button>
            <Button type="submit" variant="destructive" disabled={pending}>{pending ? tc("saving") : t("reverse")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
