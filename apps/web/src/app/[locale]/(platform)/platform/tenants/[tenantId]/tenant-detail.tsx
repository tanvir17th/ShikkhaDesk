"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Eye, LifeBuoy, Pencil, ReceiptText } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { EmptyBlock, ErrorBlock, LoadingBlock, PageBody, PageHeader, Section, toastError } from "@/components/app/page";
import { ReasonDialog } from "@/components/patterns/confirm-dialogs";
import { InvoiceActions, InvoiceDialog, SubscriptionDialog, type EditableSubscription } from "@/components/platform/billing-dialogs";
import { SupportRequestDialog } from "@/components/platform/support-request";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/client/api";
import { PlatformStatus, usePlatformFmt } from "@/lib/client/platform";

interface Detail {
  id: string; slug: string; name: string; status: string; timezone: string; defaultLocale: string; createdAt: string; archivedAt: string | null;
  institutions: { id: string; code: string; name: string; nameBn: string | null; type: string; eiin: string | null; isActive: boolean; _count: { campuses: number } }[];
  subscriptions: {
    id: string; status: string; currentPeriodStart: string; currentPeriodEnd: string; trialEndsAt: string | null; graceEndsAt: string | null;
    plan: { code: string; name: string; priceMinor: string; currency: string; billingInterval: string };
    entitlements: { featureKey: string; enabled: boolean; limitValue: number | null; source: string }[];
  }[];
  invoices: { id: string; number: string; status: string; totalMinor: string; currency: string; periodStart: string; periodEnd: string; dueAt: string | null; paidAt: string | null }[];
  memberCount: number; activeStudents: number; transitions: string[];
  supportAccess: { grantId: string; expiresAt: string } | null;
  support: { members: { id: string; status: string; name: string; identifier: string | null; lastLoginAt: string | null; roles: string[] }[]; audit: { id: string; action: string; actorType: string; targetType: string | null; occurredAt: string }[] } | null;
  can: { manage: boolean; billing: boolean; requestSupport: boolean };
}

const ACTION: Record<string, "activate" | "grace" | "suspend" | "archive"> = { ACTIVE: "activate", GRACE: "grace", SUSPENDED: "suspend", ARCHIVED: "archive" };

/** One tenant: lifecycle, subscription, SaaS invoices and (with a support window) operations. */
export function TenantDetail({ tenantId }: { tenantId: string }) {
  const t = useTranslations("platform");
  const f = usePlatformFmt();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["platform-tenant", tenantId], queryFn: () => api<Detail>(`platform/tenants/${tenantId}`) });
  const [transition, setTransition] = useState<string | null>(null);
  const [editing, setEditing] = useState<EditableSubscription | null>(null);
  const [invoicing, setInvoicing] = useState<Parameters<typeof InvoiceDialog>[0]["sub"]>(null);
  const [supportOpen, setSupportOpen] = useState(false);

  const changeStatus = async (status: string, reason: string) => {
    try {
      await api(`platform/tenants/${tenantId}/status`, { method: "PATCH", body: { status, reason } });
      toast.success(t("detail.statusChanged"));
      for (const k of ["platform-tenant", "platform-tenants", "platform-dashboard"]) void qc.invalidateQueries({ queryKey: [k] });
    } catch (e) {
      toastError(e);
    }
  };

  if (q.isLoading) return <PageBody><LoadingBlock rows={10} /></PageBody>;
  if (q.error || !q.data) return <PageBody><ErrorBlock error={q.error} onRetry={() => q.refetch()} /></PageBody>;
  const d = q.data;
  const sub = d.subscriptions.find((s) => ["TRIALING", "ACTIVE", "PAST_DUE", "GRACE"].includes(s.status)) ?? d.subscriptions[0];
  const ent = (k: string) => sub?.entitlements.find((e) => e.featureKey === k && e.source === "OVERRIDE") ?? sub?.entitlements.find((e) => e.featureKey === k);

  return (
    <>
      <PageHeader
        title={d.name}
        description={<span className="flex flex-wrap items-center gap-2"><span className="font-mono">{d.slug}.shikkhadesk.com</span> <PlatformStatus kind="tenant" status={d.status} /></span>}
        actions={
          <span className="flex flex-wrap gap-2">
            <Button variant="ghost" size="sm" asChild><Link href="/platform/tenants"><ArrowLeft /> {t("detail.back")}</Link></Button>
            {d.can.manage && d.transitions.map((s) => (
              <Button key={s} size="sm" variant={s === "ACTIVE" ? "default" : s === "ARCHIVED" || s === "SUSPENDED" ? "destructive" : "outline"} onClick={() => setTransition(s)}>
                {t(`detail.actions.${ACTION[s]}` as "detail.actions.activate")}
              </Button>
            ))}
          </span>
        }
      />
      <PageBody>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            [t("detail.students"), f.number(d.activeStudents)],
            [t("detail.members"), f.number(d.memberCount)],
            [t("detail.institutions"), f.number(d.institutions.length)],
            [t("detail.created"), f.date(d.createdAt)],
          ].map(([l, v]) => (
            <div key={l} className="rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">{l}</p><p className="num mt-1 text-xl font-semibold">{v}</p></div>
          ))}
        </div>

        <div className="grid gap-4 xl:grid-cols-2">
          <Section
            title={t("detail.subscription")}
            actions={sub && d.can.billing && (
              <span className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setEditing({ ...sub, tenantName: d.name })}><Pencil /> {t("detail.change")}</Button>
                <Button size="sm" variant="outline" onClick={() => setInvoicing({ id: sub.id, tenantName: d.name, currency: sub.plan.currency, priceMinor: sub.plan.priceMinor, currentPeriodStart: sub.currentPeriodStart, currentPeriodEnd: sub.currentPeriodEnd })}><ReceiptText /> {t("detail.invoice")}</Button>
              </span>
            )}
          >
            {!sub ? <EmptyBlock /> : (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 p-4 text-sm">
                <dt className="text-muted-foreground">{t("subs.plan")}</dt><dd className="font-medium">{sub.plan.name} · {f.money(sub.plan.priceMinor, sub.plan.currency)} / {t(`plans.interval.${sub.plan.billingInterval}` as "plans.interval.YEARLY")}</dd>
                <dt className="text-muted-foreground">{t("subs.status")}</dt><dd><PlatformStatus kind="subscription" status={sub.status} /></dd>
                <dt className="text-muted-foreground">{t("subs.renewsOn")}</dt><dd className="num">{f.date(sub.currentPeriodEnd)}</dd>
                {sub.trialEndsAt && <><dt className="text-muted-foreground">{t("subs.trialEnds")}</dt><dd className="num">{f.date(sub.trialEndsAt)}</dd></>}
                {sub.graceEndsAt && <><dt className="text-muted-foreground">{t("subs.graceEnds")}</dt><dd className="num">{f.date(sub.graceEndsAt)}</dd></>}
                <dt className="text-muted-foreground">{t("subs.seats")}</dt><dd className="num">{f.number(d.activeStudents)} / {ent("max_students")?.limitValue ? f.number(ent("max_students")!.limitValue!) : t("plans.unlimited")}</dd>
                <dt className="text-muted-foreground">{t("plans.modules")}</dt>
                <dd className="flex flex-wrap gap-1">{sub.entitlements.filter((e) => e.featureKey.startsWith("feature.")).map((e) => <Badge key={e.featureKey} variant="outline">{t(`features.${e.featureKey.slice(8)}` as "features.attendance")}</Badge>)}</dd>
              </dl>
            )}
          </Section>

          <Section title={t("detail.invoices")}>
            {!d.invoices.length ? <EmptyBlock>{t("invoices.none")}</EmptyBlock> : (
              <ul className="divide-y">
                {d.invoices.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-2 text-sm">
                    <span className="min-w-0 flex-1"><span className="font-mono text-xs">{i.number}</span><span className="block text-xs text-muted-foreground">{f.date(i.periodStart)} – {f.date(i.periodEnd)}</span></span>
                    <span className="num font-medium">{f.money(i.totalMinor, i.currency)}</span>
                    <PlatformStatus kind="invoice" status={i.status} />
                    {d.can.billing && <InvoiceActions invoice={i} />}
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>

        <Section title={t("detail.institutions")}>
          {!d.institutions.length ? <EmptyBlock>{t("detail.noInstitutions")}</EmptyBlock> : (
            <ul className="divide-y">
              {d.institutions.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-2 text-sm">
                  <span className="w-16 font-mono text-xs font-semibold">{i.code}</span>
                  <span className="min-w-0 flex-1 font-medium">{i.name}{i.nameBn && <span className="ml-2 text-muted-foreground" lang="bn">{i.nameBn}</span>}</span>
                  {i.eiin && <span className="num text-xs text-muted-foreground">EIIN {i.eiin}</span>}
                  <span className="text-xs text-muted-foreground">{t("detail.campuses", { n: i._count.campuses })}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section
          title={t("detail.supportTitle")}
          actions={!d.supportAccess && d.can.requestSupport && d.status !== "ARCHIVED" && <Button size="sm" variant="outline" onClick={() => setSupportOpen(true)}><LifeBuoy /> {t("support.request")}</Button>}
        >
          {!d.support ? (
            <p className="p-4 text-sm text-muted-foreground">{t("detail.supportLocked")}</p>
          ) : (
            <div className="space-y-4 p-4">
              <p className="flex items-center gap-2 rounded-md bg-info-subtle px-3 py-2 text-xs text-info-subtle-foreground"><Eye className="size-4" /> {t("detail.supportOpen", { time: f.dateTime(d.supportAccess!.expiresAt) })}</p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm" data-density="compact">
                  <caption className="pb-1 text-left text-xs font-semibold text-muted-foreground">{t("detail.membersTitle")}</caption>
                  <tbody className="divide-y">
                    {d.support.members.map((m) => (
                      <tr key={m.id}>
                        <td className="py-1.5 pr-3 font-medium">{m.name}</td>
                        <td className="py-1.5 pr-3 font-mono text-xs">{m.identifier}</td>
                        <td className="py-1.5 pr-3 text-xs">{m.roles.map((r) => r.replaceAll("_", " ").toLowerCase()).join(", ")}</td>
                        <td className="py-1.5 pr-3 text-xs">{m.status.toLowerCase()}</td>
                        <td className="num py-1.5 text-xs text-muted-foreground">{f.dateTime(m.lastLoginAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div>
                <p className="pb-1 text-xs font-semibold text-muted-foreground">{t("detail.tenantAudit")}</p>
                <ul className="divide-y text-sm">
                  {d.support.audit.map((a) => (
                    <li key={a.id} className="flex gap-3 py-1"><span className="font-mono text-xs">{a.action}</span><span className="flex-1 text-xs text-muted-foreground">{a.actorType}</span><span className="num text-xs text-muted-foreground">{f.dateTime(a.occurredAt)}</span></li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </Section>

        <ReasonDialog
          open={!!transition}
          onOpenChange={(o) => !o && setTransition(null)}
          title={transition ? t(`detail.confirm.${ACTION[transition]}` as "detail.confirm.activate", { name: d.name }) : ""}
          description={transition ? t(`detail.impact.${ACTION[transition]}` as "detail.impact.activate") : ""}
          actionLabel={transition ? t(`detail.actions.${ACTION[transition]}` as "detail.actions.activate") : ""}
          onConfirm={(reason) => {
            if (transition) void changeStatus(transition, reason);
            setTransition(null);
          }}
        />
        <SubscriptionDialog sub={editing} onClose={() => setEditing(null)} />
        <InvoiceDialog sub={invoicing} onClose={() => setInvoicing(null)} />
        <SupportRequestDialog tenant={{ id: d.id, name: d.name }} open={supportOpen} onOpenChange={setSupportOpen} />
      </PageBody>
    </>
  );
}
