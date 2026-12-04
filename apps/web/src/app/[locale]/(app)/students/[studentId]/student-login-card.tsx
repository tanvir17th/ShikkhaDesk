"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { CopyRow } from "@/components/app/copy-row";
import { ErrorBlock, Field, LoadingBlock, Section, toastError } from "@/components/app/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/client/api";
import { usePlatformFmt } from "@/lib/client/platform";
import { generatePassword } from "@/lib/client/temp-password";

interface Account { studentId: string; school: string; status: "ACTIVE" | "SUSPENDED" | "NOT_ACTIVATED"; lastLoginAt: string | null; mustChangePassword: boolean; canReset: boolean; blockedReason: string | null }

/** FR-002 / FR-025 — portal login status and the administrator's password reset. */
export function StudentLoginCard({ studentId, name }: { studentId: string; name: string }) {
  const t = useTranslations("studentLogin");
  const f = usePlatformFmt();
  const qc = useQueryClient();
  const key = ["student-account", studentId];
  const q = useQuery({ queryKey: key, queryFn: () => api<Account>(`tenant/students/${studentId}/account`) });
  const [open, setOpen] = useState(false);
  if (q.isLoading) return <LoadingBlock rows={2} />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const a = q.data;
  return (
    <Section title={t("cardTitle")} actions={a.canReset && <Button size="sm" variant="outline" onClick={() => setOpen(true)}><KeyRound /> {t("reset")}</Button>}>
      <div className="space-y-3 p-4 text-sm">
        <div className="flex flex-wrap gap-2">
          <Badge variant={a.status === "ACTIVE" ? "success" : a.status === "SUSPENDED" ? "warning" : "muted"}>{t(`status.${a.status}`)}</Badge>
          {a.mustChangePassword && <Badge variant="info">{t("mustChange")}</Badge>}
        </div>
        <dl className="grid grid-cols-[9rem_1fr] gap-y-1">
          <dt className="text-muted-foreground">{t("studentId")}</dt><dd className="font-mono">{a.studentId}</dd>
          <dt className="text-muted-foreground">{t("school")}</dt><dd className="font-mono">{a.school}</dd>
          {a.lastLoginAt && <><dt className="text-muted-foreground">{t("lastLogin")}</dt><dd>{f.dateTime(a.lastLoginAt)}</dd></>}
        </dl>
        {a.status === "NOT_ACTIVATED" && <p className="text-xs text-muted-foreground">{t("notActivatedHint")}</p>}
        {a.blockedReason && <p className="text-xs text-muted-foreground">{a.blockedReason}</p>}
      </div>
      {open && <ResetDialog studentId={studentId} name={name} a={a} onClose={() => setOpen(false)} onDone={() => void qc.invalidateQueries({ queryKey: key })} />}
    </Section>
  );
}

function ResetDialog({ studentId, name, a, onClose, onDone }: { studentId: string; name: string; a: Account; onClose: () => void; onDone: () => void }) {
  const t = useTranslations("studentLogin");
  const [mode, setMode] = useState<"generate" | "custom">("generate");
  const [custom, setCustom] = useState("");
  const [must, setMust] = useState(true);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const submit = async () => {
    const password = mode === "generate" ? generatePassword() : custom;
    setBusy(true);
    try {
      await api(`tenant/students/${studentId}/account/reset-password`, { method: "POST", body: { password, mustChangePasswordOnNextLogin: must } });
      setDone(password);
      onDone();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{t("resetTitle", { name })}</DialogTitle><DialogDescription>{t("resetHint")}</DialogDescription></DialogHeader>
        {done ? (
          <div className="space-y-3">
            <CopyRow id="sl-id" label={t("studentId")} value={a.studentId} />
            <CopyRow id="sl-pw" label={t("tempPassword")} value={done} />
            <p className="rounded-md bg-warning-subtle px-3 py-2 text-xs text-warning-subtle-foreground">{t("once")}</p>
          </div>
        ) : (
          <div className="space-y-4">
            <RadioGroup value={mode} onValueChange={(v) => setMode(v as "custom")} aria-label={t("tempPassword")}>
              <Label className="font-normal"><RadioGroupItem value="generate" /> {t("modeGenerate")}</Label>
              <Label className="font-normal"><RadioGroupItem value="custom" /> {t("modeCustom")}</Label>
            </RadioGroup>
            {mode === "custom" && (
              <Field id="sl-custom" label={t("tempPassword")} hint={t("passwordHint")}>
                <PasswordInput id="sl-custom" autoComplete="off" defaultVisible className="font-mono" value={custom} onChange={(e) => setCustom(e.target.value)} />
              </Field>
            )}
            <Label className="font-normal"><Switch checked={must} onCheckedChange={setMust} /> {t("forceChange")}</Label>
          </div>
        )}
        <DialogFooter>{done ? <Button onClick={onClose}>{t("done")}</Button> : <Button disabled={busy || (mode === "custom" && (custom.length < 10 || custom.length > 128))} onClick={() => void submit()}>{busy && <Loader2 className="animate-spin" />} {t("reset")}</Button>}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
