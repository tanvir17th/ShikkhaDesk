"use client";

import { useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CreditCard, ShieldCheck, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { allocateFifo, parseMoneyToMinor, PAYMENT_METHOD } from "@shikkhadesk/shared";
import { EmptyBlock, ErrorBlock, Field, LoadingBlock, PageBody, PageHeader, Section, toastError } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Link, useRouter } from "@/i18n/navigation";
import { api } from "@/lib/client/api";
import { FinanceStatusBadge, Money, minorToInput, type StudentAccount, StudentPicker, useMoney } from "@/lib/client/finance";
import { useCan } from "@/lib/client/session";
import { useToday } from "@/lib/client/today";
import { useUrlState } from "@/lib/client/url-state";
import { cn } from "@/lib/utils";

const COUNTER_METHODS = PAYMENT_METHOD.filter((m) => m !== "ONLINE_GATEWAY");

/** FR-064/065: counter collection with oldest-first or explicit allocation, idempotent submit. */
export function Collect() {
  const t = useTranslations("finance");
  const url = useUrlState({ student: "" });
  const studentId = url.get("student");
  const account = useQuery({
    queryKey: ["account", studentId],
    enabled: !!studentId,
    queryFn: () => api<StudentAccount>(`tenant/finance/students/${studentId}/account`),
  });

  return (
    <>
      <PageHeader title={t("collectTitle")} description={t("idempotent")} />
      <PageBody>
        {!studentId ? (
          <div className="mx-auto max-w-xl space-y-3 rounded-xl border bg-card p-6">
            <p className="text-sm text-muted-foreground">{t("pickStudent")}</p>
            <StudentPicker autoFocus onPick={(s) => url.set({ student: s.id })} />
          </div>
        ) : account.isLoading ? (
          <LoadingBlock rows={8} />
        ) : account.error || !account.data ? (
          <ErrorBlock error={account.error} onRetry={() => account.refetch()} />
        ) : (
          <CollectForm key={`${studentId}:${account.dataUpdatedAt}`} account={account.data} onChangeStudent={() => url.set({ student: null })} />
        )}
      </PageBody>
    </>
  );
}

function CollectForm({ account, onChangeStudent }: { account: StudentAccount; onChangeStudent: () => void }) {
  const t = useTranslations("finance");
  const tc = useTranslations("common");
  const lang = useLocale();
  const router = useRouter();
  const qc = useQueryClient();
  const can = useCan();
  const today = useToday();
  const { money } = useMoney();
  const s = account.student;
  const due = BigInt(account.totals.dueMinor);
  const items = useMemo(
    () =>
      account.openInvoices.flatMap((inv) =>
        inv.items.filter((i) => BigInt(i.outstandingMinor) > 0n).map((i) => ({ ...i, invoice: inv, outstanding: BigInt(i.outstandingMinor) })),
      ),
    [account],
  );

  const [v, setV] = useState({ amount: due > 0n ? minorToInput(due) : "", method: "CASH", reference: "", payerName: "", receivedOn: "", note: "" });
  const [mode, setMode] = useState<"fifo" | "manual">("fifo");
  const [manual, setManual] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  // One key per intended payment: retries (double-click, network blip) reuse it; any edit starts a new one.
  const keyRef = useRef<string | null>(null);
  const edit = (patch: Partial<typeof v>) => {
    keyRef.current = null;
    setV({ ...v, ...patch });
  };

  const amount = parseMoneyToMinor(v.amount);
  const manualParsed = Object.fromEntries(Object.entries(manual).map(([k, x]) => [k, x ? parseMoneyToMinor(x) : 0n]));
  const manualSum = Object.values(manualParsed).reduce<bigint>((a, x) => a + (x ?? 0n), 0n);
  const fifo = amount
    ? allocateFifo(amount, items.map((i) => ({ id: i.id, outstanding: i.outstanding, dueDate: i.invoice.dueDate, createdAt: i.invoice.issueDate })))
    : { allocations: [], unallocated: 0n };
  const fifoMap = new Map(fifo.allocations.map((a) => [a.itemId, a.amount]));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (amount == null || amount <= 0n) next.amount = t("badAmount");
    else if (amount > due) next.amount = t("tooMuch", { due: money(due) });
    if (v.method !== "CASH" && !v.reference.trim()) next.reference = t("refRequired");
    if (mode === "manual" && amount != null && manualSum !== amount) next.allocation = t("allocTotal", { allocated: money(manualSum), amount: money(amount) });
    if (mode === "manual" && Object.values(manualParsed).some((x) => x == null)) next.allocation = t("badAmount");
    setErrors(next);
    if (Object.keys(next).length) return;
    keyRef.current ??= crypto.randomUUID();
    setPending(true);
    try {
      const r = await api<{ id: string }>("tenant/finance/payments", {
        method: "POST",
        body: {
          idempotencyKey: keyRef.current, studentId: s.id, method: v.method, amountMinor: amount!.toString(), receivedOn: v.receivedOn || today,
          reference: v.reference || null, payerName: v.payerName || null, note: v.note || null,
          allocations: mode === "manual" ? Object.entries(manualParsed).filter(([, x]) => x && x > 0n).map(([invoiceItemId, x]) => ({ invoiceItemId, amountMinor: x!.toString() })) : undefined,
        },
      });
      keyRef.current = null;
      void qc.invalidateQueries({ queryKey: ["account", s.id] });
      void qc.invalidateQueries({ queryKey: ["payments"] });
      void qc.invalidateQueries({ queryKey: ["invoices"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
      router.push(`/finance/payments/${r.id}`);
    } catch (err) {
      toastError(err);
    } finally {
      setPending(false);
    }
  };

  const payOnline = async (invoiceId: string, dueMinor: string) => {
    try {
      const r = await api<{ redirectUrl: string | null; paymentId: string }>("tenant/finance/payments/online", {
        method: "POST",
        body: { idempotencyKey: crypto.randomUUID(), invoiceId, amountMinor: dueMinor, provider: "sandbox" },
      });
      if (r.redirectUrl) window.location.assign(r.redirectUrl);
      else router.push(`/finance/payments/${r.paymentId}`);
    } catch (err) {
      toastError(err);
    }
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{lang === "bn" && s.fullNameBn ? s.fullNameBn : s.fullName}</p>
            <p className="text-sm text-muted-foreground">
              {s.studentNo}
              {s.enrollment && ` · ${lang === "bn" && s.enrollment.class.nameBn ? s.enrollment.class.nameBn : s.enrollment.class.name} ${s.enrollment.section.name}${s.enrollment.rollNo ? ` · #${s.enrollment.rollNo}` : ""}`}
            </p>
          </div>
          <dl className="grid grid-cols-3 gap-4 text-right text-sm">
            <div><dt className="text-xs text-muted-foreground">{t("billed")}</dt><dd><Money minor={(BigInt(account.totals.billedMinor) - BigInt(account.totals.discountMinor)).toString()} /></dd></div>
            <div><dt className="text-xs text-muted-foreground">{t("paid")}</dt><dd><Money minor={account.totals.paidMinor} /></dd></div>
            <div><dt className="text-xs text-muted-foreground">{t("due")}</dt><dd><Money minor={account.totals.dueMinor} className="font-semibold" /></dd></div>
          </dl>
          <Button variant="ghost" size="icon-sm" aria-label={tc("close")} onClick={onChangeStudent}><X /></Button>
        </div>

        <Section title={t("openInvoices")}>
          {!account.openInvoices.length ? (
            <EmptyBlock>{t("nothingDue")}</EmptyBlock>
          ) : (
            <ul className="divide-y">
              {account.openInvoices.map((inv) => (
                <li key={inv.id} className="px-4 py-3">
                  <div className="mb-1.5 flex flex-wrap items-center gap-2 text-sm">
                    <Link href={`/finance/invoices/${inv.id}`} className="font-mono text-xs text-primary underline-offset-4 hover:underline">{inv.number}</Link>
                    <span className="text-muted-foreground">{inv.note}</span>
                    <span className={cn("text-xs", today && inv.dueDate < today ? "font-medium text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
                      {t("dueDate")} {inv.dueDate}{today && inv.dueDate < today ? ` · ${t("overdue")}` : ""}
                    </span>
                    <FinanceStatusBadge status={inv.status} />
                    {can("payment.record") && (
                      <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={() => void payOnline(inv.id, inv.dueMinor)}>
                        <CreditCard /> {t("payOnline")}
                      </Button>
                    )}
                  </div>
                  <ul className="space-y-1">
                    {inv.items.filter((i) => BigInt(i.outstandingMinor) > 0n).map((i) => (
                      <li key={i.id} className="grid grid-cols-[1fr_auto_8rem] items-center gap-3 text-sm">
                        <span className="truncate">{i.description}</span>
                        <Money minor={i.outstandingMinor} className="text-muted-foreground" />
                        {mode === "manual" ? (
                          <Input
                            aria-label={`${i.description} — ${t("amountTk")}`}
                            inputMode="decimal"
                            className="num h-8 text-right"
                            value={manual[i.id] ?? ""}
                            onChange={(e) => {
                              keyRef.current = null;
                              setManual({ ...manual, [i.id]: e.target.value });
                            }}
                          />
                        ) : (
                          <span className={cn("num text-right", fifoMap.get(i.id) ? "font-medium text-emerald-700 dark:text-emerald-400" : "text-muted-foreground")}>
                            {fifoMap.get(i.id) ? `+ ${money(fifoMap.get(i.id)!)}` : "—"}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      {can("payment.record") && due > 0n && (
        <form noValidate onSubmit={submit} className="h-fit space-y-4 rounded-xl border bg-card p-4 xl:sticky xl:top-4">
          <h2 className="text-sm font-semibold">{t("collect")}</h2>
          <Field id="p-amount" label={t("amountTk")} error={errors.amount} required>
            <div className="flex gap-2">
              <Input id="p-amount" inputMode="decimal" className="num text-right text-lg" aria-invalid={!!errors.amount} value={v.amount} onChange={(e) => edit({ amount: e.target.value })} />
              <Button type="button" variant="outline" onClick={() => edit({ amount: minorToInput(due) })}>{t("payAll")}</Button>
            </div>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field id="p-method" label={t("method")}>
              <Select value={v.method} onValueChange={(m) => edit({ method: m })}>
                <SelectTrigger id="p-method" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{COUNTER_METHODS.map((m) => <SelectItem key={m} value={m}>{t(`methods.${m}`)}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field id="p-date" label={t("receivedOn")}>
              <Input id="p-date" type="date" max={today} value={v.receivedOn || today} onChange={(e) => edit({ receivedOn: e.target.value })} />
            </Field>
          </div>
          {v.method !== "CASH" && (
            <Field id="p-ref" label={t("reference")} error={errors.reference} required>
              <Input id="p-ref" value={v.reference} onChange={(e) => edit({ reference: e.target.value })} />
            </Field>
          )}
          <Field id="p-payer" label={`${t("payerName")} (${tc("optional")})`}>
            <Input id="p-payer" value={v.payerName} onChange={(e) => edit({ payerName: e.target.value })} />
          </Field>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t("allocation")}</legend>
            <RadioGroup value={mode} onValueChange={(m) => ((keyRef.current = null), setMode(m as "fifo" | "manual"))} className="grid grid-cols-2 gap-2">
              {(["fifo", "manual"] as const).map((m) => (
                <label key={m} className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm has-[[data-state=checked]]:border-primary">
                  <RadioGroupItem value={m} /> {t(m)}
                </label>
              ))}
            </RadioGroup>
            {mode === "fifo" ? (
              <p className="text-xs text-muted-foreground">{t("fifoHint")}</p>
            ) : (
              <p className={cn("text-xs", amount != null && manualSum !== amount ? "text-destructive" : "text-muted-foreground")}>
                {t("allocTotal", { allocated: money(manualSum), amount: money(amount ?? 0n) })}
              </p>
            )}
            {errors.allocation && <p role="alert" className="text-xs text-destructive">{errors.allocation}</p>}
          </fieldset>
          <Button type="submit" className="w-full" disabled={pending}>{pending ? t("recording") : t("record")}</Button>
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground"><ShieldCheck className="mt-0.5 size-3.5 shrink-0" /> {t("idempotent")}</p>
        </form>
      )}

      {account.recentPayments.length > 0 && (
        <Section title={t("recent")}>
          <ul className="divide-y text-sm">
            {account.recentPayments.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 px-4 py-2">
                <Link href={`/finance/payments/${p.id}`} className="font-mono text-xs text-primary underline-offset-4 hover:underline">{p.receipt?.number ?? p.number}</Link>
                <span className="text-muted-foreground">{p.receivedOn} · {t(`methods.${p.method}` as "methods.CASH")}</span>
                <FinanceStatusBadge status={p.status} />
                <Money minor={p.amountMinor} className="ml-auto" />
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
