"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Building2, GraduationCap, LifeBuoy, ReceiptText, TimerReset, Wallet } from "lucide-react";
import { useTranslations } from "next-intl";
import { EmptyBlock, ErrorBlock, LoadingBlock, PageBody, PageHeader, Section } from "@/components/app/page";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/client/api";
import { usePlatformFmt } from "@/lib/client/platform";
import { cn } from "@/lib/utils";

interface Dashboard {
  tenants: { total: number; byStatus: Record<string, number> };
  institutions: number;
  activeStudents: number;
  subscriptions: { total: number; byPlan: { code: string; name: string; total: number; byStatus: Record<string, number> }[] };
  mrrMinor: Record<string, string>;
  openInvoices: { count: number; totalMinor: string };
  trialsEndingSoon: number;
  pendingSupportRequests: number;
  recentEvents: { id: string; occurredAt: string; action: string; actor: string | null; tenant: string | null }[];
}

/** SRS §12 — SaaS-wide operational KPIs. */
export function PlatformDashboard() {
  const t = useTranslations("platform");
  const f = usePlatformFmt();
  const q = useQuery({ queryKey: ["platform-dashboard"], queryFn: () => api<Dashboard>("platform/dashboard") });
  return (
    <>
      <PageHeader title={t("dashboard.title")} description={t("dashboard.description")} />
      <PageBody>
        {q.isLoading ? <LoadingBlock rows={8} /> : q.error || !q.data ? <ErrorBlock error={q.error} onRetry={() => q.refetch()} /> : (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Kpi icon={Building2} label={t("dashboard.tenants")} value={f.number(q.data.tenants.total)} href="/platform/tenants">
                <span className="flex flex-wrap gap-1">
                  {Object.entries(q.data.tenants.byStatus).filter(([, n]) => n > 0).map(([s, n]) => (
                    <span key={s} className="text-[11px] text-muted-foreground">{t(`status.tenant.${s}` as "status.tenant.ACTIVE")} {f.number(n)}</span>
                  ))}
                </span>
              </Kpi>
              <Kpi icon={GraduationCap} label={t("dashboard.activeStudents")} value={f.number(q.data.activeStudents)}>
                <span className="text-[11px] text-muted-foreground">{t("dashboard.institutions", { n: f.number(q.data.institutions) })}</span>
              </Kpi>
              <Kpi icon={Wallet} label={t("dashboard.mrr")} value={Object.entries(q.data.mrrMinor).map(([c, v]) => f.money(v, c)).join(" + ") || f.money("0")} href="/platform/subscriptions">
                <span className="text-[11px] text-muted-foreground">{t("dashboard.mrrHint")}</span>
              </Kpi>
              <Kpi icon={ReceiptText} label={t("dashboard.openInvoices")} value={f.number(q.data.openInvoices.count)} href="/platform/subscriptions?tab=invoices">
                <span className="text-[11px] text-muted-foreground">{f.money(q.data.openInvoices.totalMinor)}</span>
              </Kpi>
            </div>

            <div className="grid gap-4 lg:grid-cols-5">
              <Section title={t("dashboard.byPlan")}>
                {!q.data.subscriptions.byPlan.length ? <EmptyBlock /> : (
                  <ul className="space-y-3 p-4">
                    {q.data.subscriptions.byPlan.map((p) => (
                      <li key={p.code}>
                        <div className="flex items-baseline justify-between text-sm">
                          <span className="font-medium">{p.name} <span className="font-mono text-xs text-muted-foreground">{p.code}</span></span>
                          <span className="num font-semibold">{f.number(p.total)}</span>
                        </div>
                        <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                          <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(4, (p.total / Math.max(1, q.data.subscriptions.total)) * 100)}%` }} />
                        </div>
                        <p className="mt-1 flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                          {Object.entries(p.byStatus).map(([s, n]) => <span key={s}>{t(`status.subscription.${s}` as "status.subscription.ACTIVE")} {f.number(n)}</span>)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
              <div className="space-y-4 lg:col-span-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Attention icon={TimerReset} tone={q.data.trialsEndingSoon > 0} text={t("dashboard.trialsEnding", { n: f.number(q.data.trialsEndingSoon) })} href="/platform/subscriptions" />
                  <Attention icon={LifeBuoy} tone={q.data.pendingSupportRequests > 0} text={t("dashboard.pendingSupport", { n: f.number(q.data.pendingSupportRequests) })} href="/platform/support" />
                </div>
                <Section title={t("dashboard.recent")} actions={<Link href="/platform/audit-logs" className="text-xs text-primary hover:underline">{t("dashboard.allEvents")}</Link>}>
                  {!q.data.recentEvents.length ? <EmptyBlock /> : (
                    <ul className="divide-y">
                      {q.data.recentEvents.map((e) => (
                        <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 px-4 py-2 text-sm">
                          <span className="font-mono text-xs">{e.action}</span>
                          <span className="min-w-0 flex-1 truncate text-muted-foreground">{[e.actor, e.tenant].filter(Boolean).join(" · ")}</span>
                          <span className="num text-xs text-muted-foreground">{f.dateTime(e.occurredAt)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Section>
              </div>
            </div>
          </>
        )}
      </PageBody>
    </>
  );
}

function Kpi({ icon: Icon, label, value, href, children }: { icon: typeof Building2; label: string; value: string; href?: string; children?: React.ReactNode }) {
  const body = (
    <>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Icon className="size-3.5" /> {label}</p>
      <p className="num mt-1 text-2xl font-semibold">{value}</p>
      {children}
    </>
  );
  return href ? (
    <Link href={href} className="rounded-xl border bg-card p-4 transition-colors hover:border-primary/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">{body}</Link>
  ) : (
    <div className="rounded-xl border bg-card p-4">{body}</div>
  );
}

function Attention({ icon: Icon, tone, text, href }: { icon: typeof Building2; tone: boolean; text: string; href: string }) {
  return (
    <Link href={href} className={cn("flex items-center gap-3 rounded-xl border p-4 text-sm transition-colors hover:border-primary/50", tone ? "border-warning/50 bg-warning-subtle text-warning-subtle-foreground" : "bg-card text-muted-foreground")}>
      <Icon className="size-5 shrink-0" />
      <span className="flex-1">{text}</span>
      <ArrowRight className="size-4" />
    </Link>
  );
}
