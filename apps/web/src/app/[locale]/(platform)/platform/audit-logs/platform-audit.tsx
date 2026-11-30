"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { EmptyBlock, ErrorBlock, Field, LoadingBlock, PageBody, PageHeader } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, qs } from "@/lib/client/api";
import { usePlatformFmt, type TenantRow } from "@/lib/client/platform";
import { useUrlState } from "@/lib/client/url-state";

interface AuditPage {
  total: number; page: number; pageSize: number;
  items: { id: string; occurredAt: string; action: string; actorType: string; actor: string | null; tenant: { name: string; slug: string } | null; targetType: string | null; targetId: string | null; ipAddress: string | null; correlationId: string | null; metadata: unknown }[];
}

/** Platform-wide security and administrative events (append-only audit_logs). */
export function PlatformAudit() {
  const t = useTranslations("platform.audit");
  const f = usePlatformFmt();
  const url = useUrlState({ scope: "all", action: "", actorType: "", tenantId: "", from: "", to: "", page: "1" });
  const filters = { scope: url.get("scope"), action: url.get("action") || undefined, actorType: url.get("actorType") || undefined, tenantId: url.get("tenantId") || undefined, from: url.get("from") || undefined, to: url.get("to") || undefined, page: url.get("page") };
  const q = useQuery({ queryKey: ["platform-audit", filters], queryFn: () => api<AuditPage>(`platform/audit-logs${qs(filters)}`) });
  const tenants = useQuery({ queryKey: ["platform-tenants", "", ""], queryFn: () => api<TenantRow[]>("platform/tenants") });
  const page = Number(url.get("page"));
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / q.data.pageSize)) : 1;
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <PageBody>
        <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-3">
          <Field id="au-scope" label={t("scope")}>
            <Select value={url.get("scope")} onValueChange={(v) => url.set({ scope: v })}>
              <SelectTrigger id="au-scope" className="w-40"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">{t("scopeAll")}</SelectItem><SelectItem value="platform">{t("scopePlatform")}</SelectItem></SelectContent>
            </Select>
          </Field>
          <Field id="au-tenant" label={t("tenant")}>
            <Select value={url.get("tenantId") || "all"} onValueChange={(v) => url.set({ tenantId: v === "all" ? null : v })}>
              <SelectTrigger id="au-tenant" className="w-48"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">{t("anyTenant")}</SelectItem>{tenants.data?.map((x) => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field id="au-actor" label={t("actor")}>
            <Select value={url.get("actorType") || "all"} onValueChange={(v) => url.set({ actorType: v === "all" ? null : v })}>
              <SelectTrigger id="au-actor" className="w-40"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">{t("anyActor")}</SelectItem>{["USER", "PLATFORM_USER", "SYSTEM"].map((a) => <SelectItem key={a} value={a}>{t(`actors.${a}` as "actors.USER")}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field id="au-action" label={t("action")}><Input id="au-action" className="w-48 font-mono" placeholder="tenant.status" defaultValue={url.get("action")} onChange={(e) => url.set({ action: e.target.value })} /></Field>
          <Field id="au-from" label={t("from")}><Input id="au-from" type="date" className="w-40" value={url.get("from")} onChange={(e) => url.set({ from: e.target.value })} /></Field>
          <Field id="au-to" label={t("to")}><Input id="au-to" type="date" className="w-40" value={url.get("to")} onChange={(e) => url.set({ to: e.target.value })} /></Field>
        </div>
        {q.isLoading ? <LoadingBlock rows={10} /> : q.error || !q.data ? <ErrorBlock error={q.error} onRetry={() => q.refetch()} /> : !q.data.items.length ? <EmptyBlock /> : (
          <>
            <div className="overflow-x-auto rounded-xl border bg-card">
              <table className="w-full text-sm" data-density="compact">
                <thead className="bg-surface-muted text-xs text-muted-foreground">
                  <tr>{["time", "action", "actor", "tenant", "target", "details"].map((c) => <th key={c} scope="col" className="px-3 py-2 text-left font-semibold">{t(`col.${c}` as "col.time")}</th>)}</tr>
                </thead>
                <tbody className="divide-y align-top">
                  {q.data.items.map((a) => (
                    <tr key={a.id}>
                      <td className="num px-3 py-1.5 text-xs whitespace-nowrap">{f.dateTime(a.occurredAt)}</td>
                      <td className="px-3 py-1.5 font-mono text-xs">{a.action}</td>
                      <td className="px-3 py-1.5 text-xs">{a.actor ?? t(`actors.${a.actorType}` as "actors.USER")}{a.ipAddress && <span className="block font-mono text-[11px] text-muted-foreground">{a.ipAddress}</span>}</td>
                      <td className="px-3 py-1.5 text-xs">{a.tenant?.name ?? "—"}</td>
                      <td className="px-3 py-1.5 text-xs">{a.targetType ?? "—"}</td>
                      <td className="px-3 py-1.5 text-xs">
                        {a.metadata ? (
                          <details>
                            <summary className="cursor-pointer text-primary">{t("view")}</summary>
                            <pre className="mt-1 max-w-md overflow-x-auto rounded bg-muted p-2 text-[11px] whitespace-pre-wrap">{JSON.stringify(a.metadata, null, 2)}</pre>
                          </details>
                        ) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-end gap-2 text-sm">
              <span className="text-muted-foreground">{t("pageOf", { page: f.number(page), pages: f.number(pages), total: f.number(q.data.total) })}</span>
              <Button size="icon-sm" variant="outline" aria-label={t("prev")} disabled={page <= 1} onClick={() => url.set({ page: String(page - 1) }, false)}><ChevronLeft /></Button>
              <Button size="icon-sm" variant="outline" aria-label={t("next")} disabled={page >= pages} onClick={() => url.set({ page: String(page + 1) }, false)}><ChevronRight /></Button>
            </div>
          </>
        )}
      </PageBody>
    </>
  );
}
