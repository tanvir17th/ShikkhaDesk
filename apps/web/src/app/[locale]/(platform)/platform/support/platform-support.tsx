"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { EmptyBlock, ErrorBlock, Field, LoadingBlock, PageBody, PageHeader, toastError } from "@/components/app/page";
import { SupportRequestDialog } from "@/components/platform/support-request";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/client/api";
import { PlatformStatus, usePlatformFmt, type SupportGrant, type TenantRow } from "@/lib/client/platform";
import { useCan, useSession } from "@/lib/client/session";

/** FR-088 — time-bound, reason-logged support windows; four-eyes approval for operators. */
export function PlatformSupport() {
  const t = useTranslations("platform.support");
  const f = usePlatformFmt();
  const can = useCan();
  const { me } = useSession();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["platform-support"], queryFn: () => api<SupportGrant[]>("platform/support-access") });
  const tenants = useQuery({ queryKey: ["platform-tenants", "", ""], queryFn: () => api<TenantRow[]>("platform/tenants") });
  const [picking, setPicking] = useState(false);
  const [tenantId, setTenantId] = useState("");
  const [requestFor, setRequestFor] = useState<{ id: string; name: string } | null>(null);

  const act = async (g: SupportGrant, action: "approve" | "deny" | "revoke") => {
    try {
      await api(`platform/support-access/${g.id}/${action}`, { method: "POST", body: action === "revoke" ? undefined : {} });
      toast.success(t(`done.${action}`));
      for (const k of ["platform-support", "platform-tenant", "platform-dashboard"]) void qc.invalidateQueries({ queryKey: [k] });
    } catch (e) {
      toastError(e);
    }
  };

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} actions={can("platform.support.access") && <Button onClick={() => setPicking(true)}><Plus /> {t("request")}</Button>} />
      <PageBody>
        {q.isLoading ? <LoadingBlock rows={6} /> : q.error || !q.data ? <ErrorBlock error={q.error} onRetry={() => q.refetch()} /> : !q.data.length ? <EmptyBlock>{t("none")}</EmptyBlock> : (
          <ul className="space-y-2">
            {q.data.map((g) => {
              const mine = g.requestedById === me?.user.id;
              return (
                <li key={g.id} className="flex flex-wrap items-start gap-3 rounded-xl border bg-card p-4 text-sm">
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="flex flex-wrap items-center gap-2">
                      <Link href={`/platform/tenants/${g.tenantId}`} className="font-semibold hover:underline">{g.tenant?.name}</Link>
                      <PlatformStatus kind="support" status={g.status} />
                      <span className="text-xs text-muted-foreground">{g.durationMinutes < 60 ? t("minutes", { n: g.durationMinutes }) : t("hours", { n: g.durationMinutes / 60 })}</span>
                    </p>
                    <p>{g.reason}</p>
                    <p className="text-xs text-muted-foreground">
                      {t("requestedBy", { name: g.requestedBy ?? "—", time: f.dateTime(g.createdAt) })}
                      {g.decidedBy && ` · ${t("decidedBy", { name: g.decidedBy, time: f.dateTime(g.decidedAt) })}`}
                      {g.status === "ACTIVE" && g.expiresAt && ` · ${t("until", { time: f.dateTime(g.expiresAt) })}`}
                    </p>
                    {g.decisionNote && <p className="text-xs italic text-muted-foreground">“{g.decisionNote}”</p>}
                  </div>
                  <span className="flex gap-2">
                    {g.status === "PENDING" && can("platform.tenants.manage") && !mine && (
                      <>
                        <Button size="sm" onClick={() => void act(g, "approve")}>{t("approve")}</Button>
                        <Button size="sm" variant="outline" onClick={() => void act(g, "deny")}>{t("deny")}</Button>
                      </>
                    )}
                    {g.status === "ACTIVE" && mine && <Button size="sm" asChild variant="outline"><Link href={`/platform/tenants/${g.tenantId}`}>{t("open")}</Link></Button>}
                    {(g.status === "PENDING" || g.status === "ACTIVE") && (mine || can("platform.tenants.manage")) && <Button size="sm" variant="ghost" onClick={() => void act(g, "revoke")}>{t("revoke")}</Button>}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">{t("policy")}</p>
      </PageBody>
      <Dialog open={picking} onOpenChange={setPicking}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("pickTenant")}</DialogTitle></DialogHeader>
          <Field id="sp-tenant" label={t("tenant")}>
            <Select value={tenantId} onValueChange={setTenantId}>
              <SelectTrigger id="sp-tenant" className="w-full"><SelectValue placeholder="—" /></SelectTrigger>
              <SelectContent>{tenants.data?.filter((x) => x.status !== "ARCHIVED").map((x) => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <DialogFooter>
            <Button disabled={!tenantId} onClick={() => { const x = tenants.data?.find((y) => y.id === tenantId); if (x) setRequestFor({ id: x.id, name: x.name }); setPicking(false); }}>{t("continue")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <SupportRequestDialog tenant={requestFor} open={!!requestFor} onOpenChange={(o) => !o && setRequestFor(null)} />
    </>
  );
}
