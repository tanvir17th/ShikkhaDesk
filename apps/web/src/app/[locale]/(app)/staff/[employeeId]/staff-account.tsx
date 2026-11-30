"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, KeyRound, Link2, Loader2, UserPlus } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import type { StaffLoginRole } from "@shikkhadesk/shared";
import { ErrorBlock, Field, LoadingBlock, Section, toastError } from "@/components/app/page";
import { ReasonDialog } from "@/components/patterns/confirm-dialogs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/client/api";
import { usePlatformFmt } from "@/lib/client/platform";
import { useCan } from "@/lib/client/session";
import type { Employee } from "@/lib/client/types";

type Account =
  | { linked: false; invitation: { id: string; roleKey: StaffLoginRole; expiresAt: string; status: "OPEN" | "USED" | "REVOKED" | "EXPIRED" } | null; email: string | null; phone: string; suggestedRole: StaffLoginRole; roleOptions: StaffLoginRole[]; can: { invite: boolean } }
  | { linked: true; login: { email: string | null; phone: string | null; employeeLogin: string; lastLoginAt: string | null; mustChangePassword: boolean }; status: "ACTIVE" | "INVITED" | "SUSPENDED" | "REVOKED" | "DISABLED"; roles: string[]; can: { toggle: boolean; resetPassword: boolean }; blockedReason: string | null };

/** 14 unambiguous characters from the browser's CSPRNG (rejection-sampled, no modulo bias). */
function generate() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  let out = "";
  while (out.length < 14) for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < 224 && out.length < 14) out += abc[b % abc.length];
  return out;
}

export function StaffAccount({ e }: { e: Employee }) {
  const t = useTranslations("staff.account");
  const tr = useTranslations("staff.loginRoles");
  const f = usePlatformFmt();
  const can = useCan();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["staff-account", e.id], queryFn: () => api<Account>(`tenant/staff/${e.id}/account`) });
  const [dialog, setDialog] = useState<"invite" | "create" | "reset" | "toggle" | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["staff-account", e.id] });
  if (q.isLoading) return <LoadingBlock rows={2} />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const a = q.data;
  const toggle = async (active: boolean, reason: string) => {
    try {
      await api(`tenant/staff/${e.id}/account/toggle`, { method: "POST", body: { active, reason } });
      toast.success(t(active ? "loginReactivated" : "loginSuspended"));
      refresh();
    } catch (err) {
      toastError(err);
    }
  };
  const revoke = async (id: string) => {
    try {
      await api(`tenant/invitations/${id}/revoke`, { method: "POST" });
      refresh();
    } catch (err) {
      toastError(err);
    }
  };
  return (
    <Section title={t("title")}>
      {!a.linked ? (
        <div className="flex flex-wrap items-center gap-3 p-4 text-sm">
          <span className="min-w-56 flex-1">
            <Badge variant="muted">{t("notLinked")}</Badge>
            {a.invitation?.status === "OPEN" && <span className="ml-2 text-xs text-muted-foreground">{t("openInvite", { role: tr(a.invitation.roleKey), date: f.date(a.invitation.expiresAt) })}</span>}
            <span className="mt-1 block text-xs text-muted-foreground">{t(a.can.invite ? "notLinkedHint" : "cannotInvite")}</span>
          </span>
          {a.can.invite && a.roleOptions.length > 0 && (
            <>
              {a.invitation?.status === "OPEN" && can("student.manage") && <Button size="sm" variant="ghost" onClick={() => void revoke(a.invitation!.id)}>{t("cancelInvite")}</Button>}
              <Button size="sm" variant="outline" onClick={() => setDialog("invite")}><Link2 /> {t(a.invitation?.status === "OPEN" ? "resend" : "invite")}</Button>
              <Button size="sm" onClick={() => setDialog("create")}><UserPlus /> {t("createNow")}</Button>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-3 p-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={a.status === "ACTIVE" ? "success" : a.status === "INVITED" ? "info" : "warning"}>{t(`status.${a.status}`)}</Badge>
            {a.roles.map((r) => <Badge key={r} variant="outline">{tr(r as StaffLoginRole)}</Badge>)}
            {a.login.mustChangePassword && <Badge variant="info">{t("mustChange")}</Badge>}
            <span className="ml-auto flex gap-2">
              {a.can.resetPassword && <Button size="sm" variant="outline" onClick={() => setDialog("reset")}><KeyRound /> {t("reset")}</Button>}
              {a.can.toggle && (a.status === "ACTIVE" || a.status === "SUSPENDED") && <Button size="sm" variant={a.status === "ACTIVE" ? "destructive" : "default"} onClick={() => setDialog("toggle")}>{t(a.status === "ACTIVE" ? "suspend" : "reactivate")}</Button>}
            </span>
          </div>
          <dl className="grid grid-cols-[9rem_1fr] gap-y-1">
            <dt className="text-muted-foreground">{t("signsInWith")}</dt><dd className="font-mono text-xs">{[a.login.email, a.login.phone, a.login.employeeLogin].filter(Boolean).join(" · ")}</dd>
            <dt className="text-muted-foreground">{t("lastLogin")}</dt><dd>{f.dateTime(a.login.lastLoginAt)}</dd>
          </dl>
          {a.blockedReason && <p className="text-xs text-muted-foreground">{a.blockedReason}</p>}
        </div>
      )}
      {!a.linked && <InviteDialog open={dialog === "invite"} onClose={() => setDialog(null)} e={e} a={a} onDone={refresh} />}
      <PasswordDialog key={dialog ?? "none"} mode={dialog === "create" ? "create" : dialog === "reset" ? "reset" : null} onClose={() => setDialog(null)} e={e} a={a} onDone={refresh} />
      {a.linked && (
        <ReasonDialog
          open={dialog === "toggle"}
          onOpenChange={(o) => !o && setDialog(null)}
          title={t(a.status === "ACTIVE" ? "suspendTitle" : "reactivateTitle", { name: e.fullName })}
          description={t(a.status === "ACTIVE" ? "suspendHint" : "reactivateHint")}
          actionLabel={t(a.status === "ACTIVE" ? "suspend" : "reactivate")}
          onConfirm={(reason) => {
            void toggle(a.status !== "ACTIVE", reason);
            setDialog(null);
          }}
        />
      )}
    </Section>
  );
}

function RolePicker({ value, options, onChange }: { value: string; options: StaffLoginRole[]; onChange: (v: StaffLoginRole) => void }) {
  const t = useTranslations("staff.account");
  const tr = useTranslations("staff.loginRoles");
  return (
    <Field id="acc-role" label={t("role")}>
      <Select value={value} onValueChange={(v) => onChange(v as StaffLoginRole)}>
        <SelectTrigger id="acc-role" className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>{options.map((r) => <SelectItem key={r} value={r}>{tr(r)}</SelectItem>)}</SelectContent>
      </Select>
    </Field>
  );
}

function CopyRow({ id, label, value }: { id: string; label: string; value: string }) {
  const t = useTranslations("staff.account");
  const [copied, setCopied] = useState(false);
  return (
    <Field id={id} label={label}>
      <div className="flex gap-2">
        <Input id={id} readOnly value={value} className="font-mono text-xs" onFocus={(x) => x.currentTarget.select()} />
        <Button type="button" variant="outline" aria-label={t("copy")} onClick={() => void navigator.clipboard.writeText(value).then(() => setCopied(true), () => toast.error(t("copyFailed")))}>{copied ? <Check /> : <Copy />}</Button>
      </div>
    </Field>
  );
}

function InviteDialog({ open, onClose, e, a, onDone }: { open: boolean; onClose: () => void; e: Employee; a: Extract<Account, { linked: false }>; onDone: () => void }) {
  const t = useTranslations("staff.account");
  const [role, setRole] = useState<StaffLoginRole>(a.roleOptions.includes(a.suggestedRole) ? a.suggestedRole : a.roleOptions[0]!);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => {
    setUrl(null);
    onClose();
  };
  const create = async () => {
    setBusy(true);
    try {
      setUrl((await api<{ url: string }>(`tenant/staff/${e.id}/account/invite`, { method: "POST", body: { roleKey: role } })).url);
      onDone();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{t("inviteTitle", { name: e.fullName })}</DialogTitle><DialogDescription>{t("inviteHint")}</DialogDescription></DialogHeader>
        {url ? <><CopyRow id="acc-link" label={t("link")} value={url} /><p className="text-xs text-muted-foreground">{t("once")}</p></> : <RolePicker value={role} options={a.roleOptions} onChange={setRole} />}
        <DialogFooter>{url ? <Button onClick={close}>{t("done")}</Button> : <Button disabled={busy} onClick={() => void create()}>{busy && <Loader2 className="animate-spin" />} {t("createLink")}</Button>}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PasswordDialog({ mode, onClose, e, a, onDone }: { mode: "create" | "reset" | null; onClose: () => void; e: Employee; a: Account; onDone: () => void }) {
  const t = useTranslations("staff.account");
  const options = a.linked ? [] : a.roleOptions;
  const [role, setRole] = useState<StaffLoginRole | undefined>(!a.linked && options.includes(a.suggestedRole) ? a.suggestedRole : options[0]);
  const [loginWith, setLoginWith] = useState<"email" | "phone">(e.email ? "email" : "phone");
  const [password, setPassword] = useState("");
  const [must, setMust] = useState(true);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    try {
      const r = await api<{ identifier?: string }>(`tenant/staff/${e.id}/account${mode === "reset" ? "/reset-password" : ""}`, { method: "POST", body: { password, mustChangePassword: must, ...(mode === "create" ? { roleKey: role, loginWith } : {}) } });
      setDone(r.identifier ?? "");
      onDone();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={!!mode} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{t(mode === "reset" ? "resetTitle" : "createTitle", { name: e.fullName })}</DialogTitle><DialogDescription>{t(mode === "reset" ? "resetHint" : "createHint")}</DialogDescription></DialogHeader>
        {done !== null ? (
          <div className="space-y-3">
            {done && <CopyRow id="acc-id" label={t("signsInWith")} value={done} />}
            <CopyRow id="acc-pw" label={t("password")} value={password} />
            <p className="text-xs text-muted-foreground">{t("once")}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {mode === "create" && role && (
              <>
                <RolePicker value={role} options={options} onChange={setRole} />
                <Field id="acc-with" label={t("signsInWith")}>
                  <Select value={loginWith} onValueChange={(v) => setLoginWith(v as "email")}>
                    <SelectTrigger id="acc-with" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>{e.email && <SelectItem value="email">{e.email}</SelectItem>}<SelectItem value="phone">{e.phone}</SelectItem></SelectContent>
                  </Select>
                </Field>
              </>
            )}
            <Field id="acc-password" label={t("password")} hint={t("passwordHint")}>
              <div className="flex gap-2"><Input id="acc-password" autoComplete="off" className="font-mono" value={password} onChange={(x) => setPassword(x.target.value)} /><Button type="button" variant="outline" onClick={() => setPassword(generate())}>{t("generate")}</Button></div>
            </Field>
            <Label className="font-normal"><Switch checked={must} onCheckedChange={setMust} /> {t("forceChange")}</Label>
          </div>
        )}
        <DialogFooter>{done !== null ? <Button onClick={onClose}>{t("done")}</Button> : <Button disabled={busy || password.length < 10} onClick={() => void submit()}>{busy && <Loader2 className="animate-spin" />} {t(mode === "reset" ? "reset" : "createNow")}</Button>}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
