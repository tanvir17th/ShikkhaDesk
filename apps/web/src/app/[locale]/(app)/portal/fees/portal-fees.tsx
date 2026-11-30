"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, CreditCard, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { ErrorBlock, LoadingBlock, toastError } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/client/api";
import { FinanceStatusBadge, Money } from "@/lib/client/finance";
import { PortalPage, type PortalChild } from "@/lib/client/portal";
import { useToday } from "@/lib/client/today";
import { cn } from "@/lib/utils";

interface Fees {
  dueMinor: string;
  invoices: { id: string; number: string; status: string; issueDate: string; dueDate: string; note: string | null; subtotalMinor: string; discountMinor: string; paidMinor: string; dueMinor: string; items: { description: string; amountMinor: string; discountMinor: string; paidMinor: string }[] }[];
  payments: { id: string; number: string; method: string; status: string; amountMinor: string; receivedOn: string; receipt: { number: string } | null }[];
}

/**
 * FR-069 "Pay now": creates a PENDING payment and sends the payer to the gateway's checkout.
 * One idempotency key per click-through, so a double tap can't create two payments (BR-010).
 */
function PayNow({ invoiceId, dueMinor }: { invoiceId: string; dueMinor: string }) {
  const t = useTranslations("portal");
  const [pending, setPending] = useState(false);
  const pay = async () => {
    setPending(true);
    try {
      const r = await api<{ paymentId: string; status: string; redirectUrl: string | null }>("tenant/portal/payments", { method: "POST", body: { idempotencyKey: crypto.randomUUID(), invoiceId } });
      if (r.redirectUrl) window.location.assign(r.redirectUrl);
      else setPending(false);
    } catch (e) {
      toastError(e);
      setPending(false);
    }
  };
  return (
    <Button size="sm" disabled={pending} onClick={() => void pay()}>
      {pending ? <Loader2 className="animate-spin" /> : <CreditCard />} {t("payNow")} · <Money minor={dueMinor} />
    </Button>
  );
}

/** FR-078: invoices, dues and receipts of the selected child. */
export function PortalFees() {
  const t = useTranslations("nav");
  return <PortalPage title={t("portalFees")}>{(child) => <FeeList child={child} />}</PortalPage>;
}

function FeeList({ child }: { child: PortalChild }) {
  const t = useTranslations("portal");
  const tf = useTranslations("finance");
  const today = useToday();
  const q = useQuery({ queryKey: ["portal-fees", child.id], queryFn: () => api<Fees>(`tenant/portal/students/${child.id}/fees`) });
  if (q.isLoading) return <LoadingBlock rows={6} />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const due = BigInt(d.dueMinor);
  return (
    <div className="space-y-4">
      <div className={cn("rounded-2xl border p-4", due > 0n ? "border-amber-500/40 bg-amber-500/5" : "border-emerald-500/40 bg-emerald-500/5")}>
        <p className="text-xs font-medium text-muted-foreground">{t("dues")}</p>
        {due > 0n ? <Money minor={d.dueMinor} className="text-2xl font-semibold" /> : <p className="text-lg font-semibold">{t("noDues")}</p>}
      </div>

      <section className="rounded-2xl border bg-card">
        <h2 className="border-b px-4 py-3 text-sm font-semibold">{t("invoices")}</h2>
        <ul className="divide-y">
          {d.invoices.map((i) => (
            <li key={i.id} className="px-4 py-3 text-sm">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-medium">{i.note ?? i.number}</span>
                <FinanceStatusBadge status={i.status} />
              </div>
              <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
                <span className={cn("num", i.status !== "PAID" && today && i.dueDate < today && "font-medium text-amber-700 dark:text-amber-400")}>
                  {i.number} · {tf("dueDate")} {i.dueDate}
                </span>
                <span>
                  {i.status === "PAID" ? <Money minor={(BigInt(i.subtotalMinor) - BigInt(i.discountMinor)).toString()} /> : <><Money minor={i.dueMinor} className="font-semibold text-foreground" /> {tf("due").toLowerCase()}</>}
                </span>
              </div>
              {(i.status === "ISSUED" || i.status === "PARTIALLY_PAID") && BigInt(i.dueMinor) > 0n && (
                <div className="mt-2 flex justify-end">
                  <PayNow invoiceId={i.id} dueMinor={i.dueMinor} />
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-2xl border bg-card">
        <h2 className="border-b px-4 py-3 text-sm font-semibold">{t("payments")}</h2>
        <ul className="divide-y">
          {d.payments.map((p) => (
            <li key={p.id}>
              <Link href={`/portal/receipts/${p.id}`} className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-accent">
                <span className="min-w-0 flex-1">
                  <span className="block font-mono text-xs">{p.receipt?.number ?? p.number}</span>
                  <span className="block text-xs text-muted-foreground">{p.receivedOn} · {tf(`methods.${p.method}` as "methods.CASH")}</span>
                </span>
                {p.status === "REVERSED" && <FinanceStatusBadge status="REVERSED" />}
                <Money minor={p.amountMinor} className={cn("font-medium", p.status === "REVERSED" && "text-muted-foreground line-through")} />
                <ChevronRight className="size-4 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
