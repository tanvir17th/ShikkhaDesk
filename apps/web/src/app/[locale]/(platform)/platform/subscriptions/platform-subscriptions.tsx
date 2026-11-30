"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Pencil, ReceiptText } from "lucide-react";
import { useTranslations } from "next-intl";
import { SAAS_INVOICE_STATUS } from "@shikkhadesk/shared";
import { EmptyBlock, ErrorBlock, LoadingBlock, PageBody, PageHeader } from "@/components/app/page";
import { InvoiceActions, InvoiceDialog, SubscriptionDialog, type EditableSubscription } from "@/components/platform/billing-dialogs";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Link } from "@/i18n/navigation";
import { api, qs } from "@/lib/client/api";
import { PlatformStatus, usePlatformFmt, type SaasInvoiceRow, type SubscriptionRow } from "@/lib/client/platform";
import { useCan } from "@/lib/client/session";
import { useUrlState } from "@/lib/client/url-state";
import { cn } from "@/lib/utils";

/** FR-012 – FR-016 — tenant subscriptions and SaaS invoices (separate from student fees, BR-008). */
export function PlatformSubscriptions() {
  const t = useTranslations("platform");
  const url = useUrlState({ tab: "subscriptions", status: "" });
  return (
    <>
      <PageHeader title={t("subs.title")} description={t("subs.description")} />
      <PageBody>
        <Tabs value={url.get("tab")} onValueChange={(v) => url.set({ tab: v })}>
          <TabsList>
            <TabsTrigger value="subscriptions">{t("subs.tab")}</TabsTrigger>
            <TabsTrigger value="invoices">{t("invoices.tab")}</TabsTrigger>
          </TabsList>
          <TabsContent value="subscriptions" className="mt-4"><Subscriptions /></TabsContent>
          <TabsContent value="invoices" className="mt-4"><Invoices status={url.get("status")} onStatus={(s) => url.set({ status: s })} /></TabsContent>
        </Tabs>
      </PageBody>
    </>
  );
}

function Subscriptions() {
  const t = useTranslations("platform");
  const f = usePlatformFmt();
  const can = useCan();
  const q = useQuery({ queryKey: ["platform-subscriptions"], queryFn: () => api<SubscriptionRow[]>("platform/subscriptions") });
  const [editing, setEditing] = useState<EditableSubscription | null>(null);
  const [invoicing, setInvoicing] = useState<Parameters<typeof InvoiceDialog>[0]["sub"]>(null);
  if (q.isLoading) return <LoadingBlock rows={8} />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data.length) return <EmptyBlock />;
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full text-sm" data-density="compact">
        <thead className="bg-surface-muted text-xs text-muted-foreground">
          <tr>{["tenant", "plan", "status", "seats", "renewsOn", "trialGrace"].map((c) => <th key={c} scope="col" className="px-3 py-2 text-left font-semibold">{t(`subs.col.${c}` as "subs.col.tenant")}</th>)}<th /></tr>
        </thead>
        <tbody className="divide-y">
          {q.data.map((s) => {
            const pct = s.seats.limit ? Math.min(100, (s.seats.used / s.seats.limit) * 100) : 0;
            return (
              <tr key={s.id} className="hover:bg-muted/40">
                <td className="px-3 py-2"><Link href={`/platform/tenants/${s.tenant.id}`} className="font-medium hover:underline">{s.tenant.name}</Link><span className="block font-mono text-xs text-muted-foreground">{s.tenant.slug}</span></td>
                <td className="px-3 py-2">{s.plan.name}<span className="block text-xs text-muted-foreground">{f.money(s.plan.priceMinor, s.plan.currency)} / {t(`plans.interval.${s.plan.billingInterval}` as "plans.interval.YEARLY")}</span></td>
                <td className="px-3 py-2"><PlatformStatus kind="subscription" status={s.status} /></td>
                <td className="min-w-36 px-3 py-2">
                  <span className="num text-xs">{f.number(s.seats.used)} / {s.seats.limit ? f.number(s.seats.limit) : "∞"}</span>
                  {s.seats.limit && (
                    <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-muted" role="meter" aria-valuenow={s.seats.used} aria-valuemin={0} aria-valuemax={s.seats.limit} aria-label={t("subs.seats")}>
                      <span className={cn("block h-full rounded-full", pct >= 100 ? "bg-destructive" : pct >= 85 ? "bg-warning" : "bg-primary")} style={{ width: `${pct}%` }} />
                    </span>
                  )}
                </td>
                <td className="num px-3 py-2 whitespace-nowrap">{f.date(s.currentPeriodEnd)}</td>
                <td className="num px-3 py-2 text-xs whitespace-nowrap text-muted-foreground">{s.trialEndsAt ? `${t("subs.trial")} ${f.date(s.trialEndsAt)}` : s.graceEndsAt ? `${t("subs.grace")} ${f.date(s.graceEndsAt)}` : "—"}</td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {can("platform.billing.manage") && (
                    <span className="flex justify-end gap-1">
                      <Button size="icon-sm" variant="ghost" aria-label={t("subs.editTitle", { tenant: s.tenant.name })} onClick={() => setEditing({ ...s, tenantName: s.tenant.name })}><Pencil /></Button>
                      <Button size="icon-sm" variant="ghost" aria-label={t("invoices.newTitle", { tenant: s.tenant.name })} onClick={() => setInvoicing({ id: s.id, tenantName: s.tenant.name, currency: s.plan.currency, priceMinor: s.plan.priceMinor, currentPeriodStart: s.currentPeriodStart, currentPeriodEnd: s.currentPeriodEnd })}><ReceiptText /></Button>
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <SubscriptionDialog sub={editing} onClose={() => setEditing(null)} />
      <InvoiceDialog sub={invoicing} onClose={() => setInvoicing(null)} />
    </div>
  );
}

function Invoices({ status, onStatus }: { status: string; onStatus: (s: string | null) => void }) {
  const t = useTranslations("platform");
  const f = usePlatformFmt();
  const can = useCan();
  const q = useQuery({ queryKey: ["platform-invoices", status], queryFn: () => api<SaasInvoiceRow[]>(`platform/invoices${qs({ status: status || undefined })}`) });
  return (
    <div className="space-y-3">
      <Select value={status || "all"} onValueChange={(v) => onStatus(v === "all" ? null : v)}>
        <SelectTrigger aria-label={t("invoices.statusFilter")} className="w-44"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{t("invoices.allStatuses")}</SelectItem>
          {SAAS_INVOICE_STATUS.map((s) => <SelectItem key={s} value={s}>{t(`status.invoice.${s}`)}</SelectItem>)}
        </SelectContent>
      </Select>
      {q.isLoading ? <LoadingBlock rows={6} /> : q.error || !q.data ? <ErrorBlock error={q.error} onRetry={() => q.refetch()} /> : !q.data.length ? <EmptyBlock>{t("invoices.none")}</EmptyBlock> : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm" data-density="compact">
            <thead className="bg-surface-muted text-xs text-muted-foreground">
              <tr>{["number", "tenant", "period", "total", "due", "status"].map((c) => <th key={c} scope="col" className={cn("px-3 py-2 font-semibold", c === "total" ? "text-right" : "text-left")}>{t(`invoices.col.${c}` as "invoices.col.number")}</th>)}<th /></tr>
            </thead>
            <tbody className="divide-y">
              {q.data.map((i) => (
                <tr key={i.id} className="hover:bg-muted/40">
                  <td className="px-3 py-2 font-mono text-xs">{i.number}</td>
                  <td className="px-3 py-2"><Link href={`/platform/tenants/${i.tenant.id}`} className="hover:underline">{i.tenant.name}</Link></td>
                  <td className="num px-3 py-2 text-xs whitespace-nowrap">{f.date(i.periodStart)} – {f.date(i.periodEnd)}</td>
                  <td className="num px-3 py-2 text-right font-medium whitespace-nowrap">{f.money(i.totalMinor, i.currency)}</td>
                  <td className="num px-3 py-2 text-xs whitespace-nowrap">{i.paidAt ? `${t("invoices.paidOn")} ${f.date(i.paidAt)}` : f.date(i.dueAt)}</td>
                  <td className="px-3 py-2"><PlatformStatus kind="invoice" status={i.status} />{i.providerRef && <span className="block font-mono text-[11px] text-muted-foreground">{i.providerRef}</span>}</td>
                  <td className="px-3 py-2 text-right">{can("platform.billing.manage") && <InvoiceActions invoice={i} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
