"use client";

import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Clock, FileDown, XCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { ErrorBlock, LoadingBlock, PageBody, PageHeader } from "@/components/app/page";
import { PdfButton } from "@/components/app/pdf-button";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/client/api";
import { Money } from "@/lib/client/finance";

interface PaymentStatus { id: string; number: string; status: "PENDING" | "CONFIRMED" | "FAILED" | "REVERSED"; amountMinor: string; receiptNumber: string | null; invoiceNumber: string | null }

/**
 * Where the gateway sends the payer back. Arriving here proves NOTHING (BR-009): the page shows
 * the ledger's status and waits for the provider's signed, server-verified webhook.
 */
export function PaymentReturn() {
  const t = useTranslations("payment");
  const id = useSearchParams().get("payment") ?? "";
  const valid = /^[0-9a-f-]{36}$/.test(id);
  const q = useQuery({
    queryKey: ["portal-payment", id],
    enabled: valid,
    queryFn: () => api<PaymentStatus>(`tenant/portal/payments/${id}`),
    // Poll while the gateway confirmation is on its way (stop after ~2 minutes).
    refetchInterval: (query) => (query.state.data?.status === "PENDING" && query.state.dataUpdateCount < 60 ? 2_000 : false),
  });

  return (
    <>
      <PageHeader title={t("title")} />
      <PageBody>
        {!valid ? <ErrorBlock error={new Error(t("missing"))} /> : q.isLoading ? <LoadingBlock rows={3} /> : q.error || !q.data ? <ErrorBlock error={q.error} onRetry={() => q.refetch()} /> : (
          <div role="status" aria-live="polite" className="mx-auto max-w-md space-y-4 rounded-2xl border bg-card p-6 text-center">
            {q.data.status === "CONFIRMED" ? (
              <>
                <CheckCircle2 className="mx-auto size-12 text-success" />
                <h2 className="text-xl font-semibold">{t("confirmed")}</h2>
                <p className="text-sm text-muted-foreground">{t("confirmedHint", { receipt: q.data.receiptNumber ?? "" })}</p>
              </>
            ) : q.data.status === "PENDING" ? (
              <>
                <Clock className="mx-auto size-12 animate-pulse text-warning" />
                <h2 className="text-xl font-semibold">{t("pending")}</h2>
                <p className="text-sm text-muted-foreground">{t("pendingHint")}</p>
              </>
            ) : (
              <>
                <XCircle className="mx-auto size-12 text-destructive" />
                <h2 className="text-xl font-semibold">{t("failed")}</h2>
                <p className="text-sm text-muted-foreground">{t("failedHint")}</p>
              </>
            )}
            <p className="text-sm"><Money minor={q.data.amountMinor} className="text-lg font-semibold" /> · <span className="font-mono text-xs">{q.data.number}</span>{q.data.invoiceNumber && <span className="font-mono text-xs"> · {q.data.invoiceNumber}</span>}</p>
            <div className="flex flex-wrap justify-center gap-2">
              {q.data.status === "CONFIRMED" && (
                <>
                  <Button asChild variant="outline" size="sm"><Link href={`/portal/receipts/${q.data.id}`}><FileDown /> {t("viewReceipt")}</Link></Button>
                  <PdfButton path={`tenant/portal/receipts/${q.data.id}/receipt.pdf`} fileName={`receipt-${q.data.receiptNumber}.pdf`} label={t("downloadReceipt")} />
                </>
              )}
              <Button asChild variant="ghost" size="sm"><Link href="/portal/fees">{t("backToFees")}</Link></Button>
            </div>
          </div>
        )}
      </PageBody>
    </>
  );
}
