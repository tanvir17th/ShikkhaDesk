"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Field, toastError } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/client/api";

const DURATIONS = [15, 30, 60, 120, 240, 480];

/** FR-088 — ask for a time-bound, reason-logged support window into ONE tenant. */
export function SupportRequestDialog({ tenant, open, onOpenChange }: { tenant: { id: string; name: string } | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const t = useTranslations("platform.support");
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [minutes, setMinutes] = useState("60");
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    if (!tenant) return;
    setSaving(true);
    try {
      const r = await api<{ status: string }>("platform/support-access", { method: "POST", body: { tenantId: tenant.id, reason, durationMinutes: Number(minutes) } });
      toast.success(r.status === "ACTIVE" ? t("grantedNow") : t("requested"));
      for (const k of ["platform-support", "platform-tenant", "platform-dashboard"]) void qc.invalidateQueries({ queryKey: [k] });
      setReason("");
      onOpenChange(false);
    } catch (e) {
      toastError(e);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("requestTitle", { tenant: tenant?.name ?? "" })}</DialogTitle>
          <DialogDescription>{t("requestHint")}</DialogDescription>
        </DialogHeader>
        <Field id="sr-reason" label={t("reason")} hint={t("reasonHint")}>
          <Textarea id="sr-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Field id="sr-duration" label={t("duration")}>
          <Select value={minutes} onValueChange={setMinutes}>
            <SelectTrigger id="sr-duration" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{DURATIONS.map((m) => <SelectItem key={m} value={String(m)}>{m < 60 ? t("minutes", { n: m }) : t("hours", { n: m / 60 })}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>{t("cancel")}</Button>
          <Button disabled={saving || reason.trim().length < 10} onClick={() => void submit()}>{saving && <Loader2 className="animate-spin" />} {t("submit")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
