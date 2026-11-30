"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { SUBSCRIPTION_STATUS } from "@shikkhadesk/shared";
import { Field, toastError } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/client/api";
import { toMajor, toMinor, type Plan } from "@/lib/client/platform";
import { toast } from "sonner";

const isoDay = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : "");
const refresh = (qc: ReturnType<typeof useQueryClient>) => {
  for (const k of ["platform-subscriptions", "platform-invoices", "platform-tenant", "platform-tenants", "platform-dashboard"]) void qc.invalidateQueries({ queryKey: [k] });
};

export interface EditableSubscription { id: string; status: string; plan: { code: string }; currentPeriodEnd: string; trialEndsAt: string | null; graceEndsAt: string | null; tenantName: string }

/** FR-012 / FR-013 / FR-015 — plan, status, renewal, trial and grace; a reason is mandatory. */
export function SubscriptionDialog({ sub, onClose }: { sub: EditableSubscription | null; onClose: () => void }) {
  const t = useTranslations("platform.subs");
  const ts = useTranslations("platform.status.subscription");
  const qc = useQueryClient();
  const plans = useQuery({ queryKey: ["platform-plans"], enabled: !!sub, queryFn: () => api<Plan[]>("platform/plans") });
  const [v, setV] = useState({ planCode: "", status: "", periodEnd: "", trialEnds: "", graceEnds: "", reason: "" });
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load the form when the dialog opens
    if (sub) setV({ planCode: sub.plan.code, status: sub.status, periodEnd: isoDay(sub.currentPeriodEnd), trialEnds: isoDay(sub.trialEndsAt), graceEnds: isoDay(sub.graceEndsAt), reason: "" });
  }, [sub]);
  const save = async () => {
    if (!sub) return;
    setSaving(true);
    try {
      await api(`platform/subscriptions/${sub.id}`, {
        method: "PATCH",
        body: {
          ...(v.planCode !== sub.plan.code ? { planCode: v.planCode } : {}),
          ...(v.status !== sub.status ? { status: v.status } : {}),
          ...(v.periodEnd !== isoDay(sub.currentPeriodEnd) ? { currentPeriodEnd: v.periodEnd } : {}),
          ...(v.trialEnds !== isoDay(sub.trialEndsAt) ? { trialEndsAt: v.trialEnds || null } : {}),
          ...(v.graceEnds !== isoDay(sub.graceEndsAt) ? { graceEndsAt: v.graceEnds || null } : {}),
          reason: v.reason,
        },
      });
      toast.success(t("saved"));
      refresh(qc);
      onClose();
    } catch (e) {
      toastError(e);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open={!!sub} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("editTitle", { tenant: sub?.tenantName ?? "" })}</DialogTitle>
          <DialogDescription>{t("editHint")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="s-plan" label={t("plan")}>
            <Select value={v.planCode} onValueChange={(x) => setV({ ...v, planCode: x })}>
              <SelectTrigger id="s-plan" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{plans.data?.filter((p) => p.isActive || p.code === sub?.plan.code).map((p) => <SelectItem key={p.code} value={p.code}>{p.name}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field id="s-status" label={t("status")}>
            <Select value={v.status} onValueChange={(x) => setV({ ...v, status: x })}>
              <SelectTrigger id="s-status" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{SUBSCRIPTION_STATUS.map((s) => <SelectItem key={s} value={s}>{ts(s)}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field id="s-end" label={t("renewsOn")}><Input id="s-end" type="date" value={v.periodEnd} onChange={(e) => setV({ ...v, periodEnd: e.target.value })} /></Field>
          <Field id="s-trial" label={t("trialEnds")}><Input id="s-trial" type="date" value={v.trialEnds} onChange={(e) => setV({ ...v, trialEnds: e.target.value })} /></Field>
          <Field id="s-grace" label={t("graceEnds")}><Input id="s-grace" type="date" value={v.graceEnds} onChange={(e) => setV({ ...v, graceEnds: e.target.value })} /></Field>
          <Field id="s-reason" label={t("reason")} className="sm:col-span-2"><Textarea id="s-reason" rows={2} value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} /></Field>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>{t("cancel")}</Button>
          <Button disabled={saving || v.reason.trim().length < 5} onClick={() => void save()}>{saving && <Loader2 className="animate-spin" />} {t("save")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** FR-016 — a SaaS invoice for one subscription period (BR-008: never a student fee). */
export function InvoiceDialog({ sub, onClose }: { sub: { id: string; tenantName: string; currency: string; priceMinor: string; currentPeriodStart: string; currentPeriodEnd: string } | null; onClose: () => void }) {
  const t = useTranslations("platform.invoices");
  const qc = useQueryClient();
  const [v, setV] = useState({ start: "", end: "", amount: "", tax: "0", due: "", issue: true });
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!sub) return;
    const due = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load the form when the dialog opens
    setV({ start: isoDay(sub.currentPeriodStart), end: isoDay(sub.currentPeriodEnd), amount: toMajor(sub.priceMinor), tax: "0", due, issue: true });
  }, [sub]);
  const save = async () => {
    if (!sub) return;
    const subtotal = toMinor(v.amount);
    const tax = toMinor(v.tax || "0");
    if (!subtotal || !tax) return toast.error(t("badAmount"));
    setSaving(true);
    try {
      const r = await api<{ number: string }>("platform/invoices", { method: "POST", body: { subscriptionId: sub.id, periodStart: v.start, periodEnd: v.end, subtotalMinor: subtotal, taxMinor: tax, dueDate: v.due, issue: v.issue } });
      toast.success(t("created", { number: r.number }));
      refresh(qc);
      onClose();
    } catch (e) {
      toastError(e);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open={!!sub} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("newTitle", { tenant: sub?.tenantName ?? "" })}</DialogTitle>
          <DialogDescription>{t("newHint")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="i-start" label={t("periodStart")}><Input id="i-start" type="date" value={v.start} onChange={(e) => setV({ ...v, start: e.target.value })} /></Field>
          <Field id="i-end" label={t("periodEnd")}><Input id="i-end" type="date" value={v.end} onChange={(e) => setV({ ...v, end: e.target.value })} /></Field>
          <Field id="i-amount" label={t("amount", { currency: sub?.currency ?? "" })}><Input id="i-amount" inputMode="decimal" className="num text-right" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} /></Field>
          <Field id="i-tax" label={t("tax", { currency: sub?.currency ?? "" })}><Input id="i-tax" inputMode="decimal" className="num text-right" value={v.tax} onChange={(e) => setV({ ...v, tax: e.target.value })} /></Field>
          <Field id="i-due" label={t("due")}><Input id="i-due" type="date" value={v.due} onChange={(e) => setV({ ...v, due: e.target.value })} /></Field>
          <label className="flex items-center gap-2 self-end pb-2 text-sm"><Checkbox checked={v.issue} onCheckedChange={(x) => setV({ ...v, issue: x === true })} /> {t("issueNow")}</label>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>{t("cancel")}</Button>
          <Button disabled={saving || !v.start || !v.end || !v.due} onClick={() => void save()}>{saving && <Loader2 className="animate-spin" />} {t("create")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Issue / record payment / void / write off — each move validated and audited by the API. */
export function InvoiceActions({ invoice }: { invoice: { id: string; number: string; status: string } }) {
  const t = useTranslations("platform.invoices");
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<"pay" | "void" | "uncollectible" | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      await api(`platform/invoices/${invoice.id}/actions`, { method: "POST", body });
      toast.success(t("updated", { number: invoice.number }));
      refresh(qc);
      setDialog(null);
      setText("");
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };
  const options = ({ DRAFT: ["issue", "void"], OPEN: ["pay", "void", "uncollectible"], UNCOLLECTIBLE: ["pay"] } as Record<string, string[]>)[invoice.status] ?? [];
  if (!options.length) return null;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button size="sm" variant="outline" disabled={busy}>{t("actions")}</Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {options.map((o) => (
            <DropdownMenuItem key={o} onSelect={() => (o === "issue" ? void run({ action: "issue" }) : setDialog(o as "pay"))}>{t(`action.${o}` as "action.pay")}</DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={!!dialog} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{dialog && t(`action.${dialog}` as "action.pay")} · {invoice.number}</DialogTitle>
            <DialogDescription>{dialog === "pay" ? t("payHint") : t("reasonHint")}</DialogDescription>
          </DialogHeader>
          <Field id="ia-text" label={dialog === "pay" ? t("providerRef") : t("reason")}>
            {dialog === "pay" ? <Input id="ia-text" value={text} onChange={(e) => setText(e.target.value)} /> : <Textarea id="ia-text" rows={2} value={text} onChange={(e) => setText(e.target.value)} />}
          </Field>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDialog(null)}>{t("cancel")}</Button>
            <Button disabled={busy || text.trim().length < (dialog === "pay" ? 2 : 5)} onClick={() => void run(dialog === "pay" ? { action: "pay", providerRef: text } : { action: dialog, reason: text })}>
              {busy && <Loader2 className="animate-spin" />} {dialog && t(`action.${dialog}` as "action.pay")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
