"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Pencil, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { PLATFORM_FEATURES } from "@shikkhadesk/shared";
import { EmptyBlock, ErrorBlock, Field, LoadingBlock, PageBody, PageHeader, toastError } from "@/components/app/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/client/api";
import { toMajor, toMinor, usePlatformFmt, type Plan } from "@/lib/client/platform";
import { useCan } from "@/lib/client/session";
import { cn } from "@/lib/utils";

/** FR-011 / FR-014 — plans, prices (BDT / USD) and module entitlements. */
export function PlatformPlans() {
  const t = useTranslations("platform.plans");
  const tf = useTranslations("platform.features");
  const f = usePlatformFmt();
  const can = useCan();
  const q = useQuery({ queryKey: ["platform-plans"], queryFn: () => api<Plan[]>("platform/plans") });
  const [editing, setEditing] = useState<Plan | "new" | null>(null);
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} actions={can("platform.plans.manage") && <Button onClick={() => setEditing("new")}><Plus /> {t("new")}</Button>} />
      <PageBody>
        {q.isLoading ? <LoadingBlock rows={6} /> : q.error || !q.data ? <ErrorBlock error={q.error} onRetry={() => q.refetch()} /> : !q.data.length ? <EmptyBlock /> : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {q.data.map((p) => (
              <article key={p.id} className={cn("flex flex-col rounded-2xl border bg-card p-5", !p.isActive && "opacity-60")}>
                <header className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <h2 className="font-semibold">{p.name}</h2>
                    <p className="font-mono text-xs text-muted-foreground">{p.code}</p>
                  </div>
                  {!p.isActive && <Badge variant="muted">{t("inactive")}</Badge>}
                  {can("platform.plans.manage") && <Button size="icon-sm" variant="ghost" aria-label={t("edit", { name: p.name })} onClick={() => setEditing(p)}><Pencil /></Button>}
                </header>
                <p className="num mt-3 text-2xl font-semibold">{f.money(p.priceMinor, p.currency)} <span className="text-sm font-normal text-muted-foreground">/ {t(`interval.${p.billingInterval}`)}</span></p>
                <dl className="mt-3 grid grid-cols-2 gap-1 text-sm">
                  <dt className="text-muted-foreground">{t("maxStudents")}</dt><dd className="num text-right">{p.entitlements.maxStudents == null ? t("unlimited") : f.number(p.entitlements.maxStudents)}</dd>
                  <dt className="text-muted-foreground">{t("maxCampuses")}</dt><dd className="num text-right">{p.entitlements.maxCampuses == null ? t("unlimited") : f.number(p.entitlements.maxCampuses)}</dd>
                  <dt className="text-muted-foreground">{t("subscriptions")}</dt><dd className="num text-right">{f.number(p.subscriptions)}</dd>
                </dl>
                <p className="mt-3 flex flex-wrap gap-1">{p.entitlements.features.map((x) => <Badge key={x} variant="outline">{tf(x as "attendance")}</Badge>)}</p>
              </article>
            ))}
          </div>
        )}
        <PlanDialog plan={editing} onClose={() => setEditing(null)} />
      </PageBody>
    </>
  );
}

const BLANK = { code: "", name: "", price: "", currency: "BDT" as "BDT" | "USD", interval: "YEARLY" as "MONTHLY" | "YEARLY", maxStudents: "", maxCampuses: "", features: [] as string[], isActive: true, applyToExisting: false };

function PlanDialog({ plan, onClose }: { plan: Plan | "new" | null; onClose: () => void }) {
  const t = useTranslations("platform.plans");
  const tf = useTranslations("platform.features");
  const qc = useQueryClient();
  const isNew = plan === "new";
  const [v, setV] = useState(BLANK);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!plan) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load the form when the dialog opens
    setV(plan === "new" ? BLANK : {
      code: plan.code, name: plan.name, price: toMajor(plan.priceMinor), currency: plan.currency, interval: plan.billingInterval,
      maxStudents: plan.entitlements.maxStudents?.toString() ?? "", maxCampuses: plan.entitlements.maxCampuses?.toString() ?? "", features: plan.entitlements.features, isActive: plan.isActive, applyToExisting: false,
    });
  }, [plan]);
  const save = async () => {
    const priceMinor = toMinor(v.price);
    if (!priceMinor) return toast.error(t("badPrice"));
    const entitlements = { maxStudents: v.maxStudents ? Number(v.maxStudents) : null, maxCampuses: v.maxCampuses ? Number(v.maxCampuses) : null, features: v.features };
    const body = { name: v.name, priceMinor, currency: v.currency, billingInterval: v.interval, entitlements, isActive: v.isActive };
    setSaving(true);
    try {
      if (isNew) await api("platform/plans", { method: "POST", body: { ...body, code: v.code } });
      else {
        const r = await api<{ appliedToSubscriptions: number }>(`platform/plans/${(plan as Plan).id}`, { method: "PATCH", body: { ...body, applyToExisting: v.applyToExisting } });
        if (r.appliedToSubscriptions) toast.info(t("applied", { n: r.appliedToSubscriptions }));
      }
      toast.success(t("saved"));
      void qc.invalidateQueries({ queryKey: ["platform-plans"] });
      onClose();
    } catch (e) {
      toastError(e);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open={!!plan} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{isNew ? t("new") : t("edit", { name: (plan as Plan | null)?.name ?? "" })}</DialogTitle>
          <DialogDescription>{t("dialogHint")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="p-code" label={t("code")}><Input id="p-code" className="font-mono" disabled={!isNew} value={v.code} onChange={(e) => setV({ ...v, code: e.target.value.toUpperCase() })} /></Field>
          <Field id="p-name" label={t("name")}><Input id="p-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
          <Field id="p-price" label={t("price")}><Input id="p-price" inputMode="decimal" className="num text-right" value={v.price} onChange={(e) => setV({ ...v, price: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field id="p-cur" label={t("currency")}>
              <Select value={v.currency} onValueChange={(x) => setV({ ...v, currency: x as "BDT" })}>
                <SelectTrigger id="p-cur" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="BDT">BDT ৳</SelectItem><SelectItem value="USD">USD $</SelectItem></SelectContent>
              </Select>
            </Field>
            <Field id="p-int" label={t("billing")}>
              <Select value={v.interval} onValueChange={(x) => setV({ ...v, interval: x as "YEARLY" })}>
                <SelectTrigger id="p-int" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="MONTHLY">{t("interval.MONTHLY")}</SelectItem><SelectItem value="YEARLY">{t("interval.YEARLY")}</SelectItem></SelectContent>
              </Select>
            </Field>
          </div>
          <Field id="p-ms" label={t("maxStudents")} hint={t("blankUnlimited")}><Input id="p-ms" inputMode="numeric" className="num" value={v.maxStudents} onChange={(e) => setV({ ...v, maxStudents: e.target.value.replace(/\D/g, "") })} /></Field>
          <Field id="p-mc" label={t("maxCampuses")} hint={t("blankUnlimited")}><Input id="p-mc" inputMode="numeric" className="num" value={v.maxCampuses} onChange={(e) => setV({ ...v, maxCampuses: e.target.value.replace(/\D/g, "") })} /></Field>
          <fieldset className="sm:col-span-2">
            <legend className="mb-1.5 text-sm font-medium">{t("modules")}</legend>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {PLATFORM_FEATURES.map((x) => (
                <label key={x} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={v.features.includes(x)} onCheckedChange={(on) => setV({ ...v, features: on ? [...v.features, x] : v.features.filter((y) => y !== x) })} /> {tf(x)}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="flex items-center gap-2 text-sm"><Switch checked={v.isActive} onCheckedChange={(x) => setV({ ...v, isActive: x })} /> {t("activeForSale")}</label>
          {!isNew && (
            <label className="flex items-start gap-2 text-sm sm:col-span-2">
              <Checkbox className="mt-0.5" checked={v.applyToExisting} onCheckedChange={(x) => setV({ ...v, applyToExisting: x === true })} />
              <span>{t("applyExisting")}<span className="block text-xs text-muted-foreground">{t("applyExistingHint")}</span></span>
            </label>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>{t("cancel")}</Button>
          <Button disabled={saving || !v.name || !v.price || (isNew && !v.code)} onClick={() => void save()}>{saving && <Loader2 className="animate-spin" />} {t("save")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
