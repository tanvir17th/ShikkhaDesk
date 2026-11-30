"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, KeyRound, Loader2, UserCheck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { ErrorBlock, LoadingBlock, Section, toastError } from "@/components/app/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/client/api";
import { useMoney } from "@/lib/client/finance";

type InviteState = { id: string; status: "OPEN" | "USED" | "REVOKED" | "EXPIRED"; sentTo: string | null; expiresAt: string; usedAt: string | null } | null;
interface Access {
  student: { id: string; fullName: string; hasLogin: boolean; invitation: InviteState };
  guardians: { id: string; fullName: string; fullNameBn: string | null; relationship: string; phone: string; hasEmail: boolean; hasLogin: boolean; invitation: InviteState }[];
}
interface Issued { id: string; url: string; expiresAt: string; emailed: boolean }

/**
 * FR-003 / FR-029 / FR-030 — who in this family can sign in to the portal, and single-use,
 * time-limited invitation links for those who can't yet. The link is shown ONCE.
 */
export function PortalAccess({ studentId, canManage }: { studentId: string; canManage: boolean }) {
  const t = useTranslations("invites");
  const lang = useLocale();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["portal-access", studentId], queryFn: () => api<Access>(`tenant/students/${studentId}/portal-access`) });
  const [issued, setIssued] = useState<(Issued & { who: string }) | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const invite = async (path: string, who: string, sendEmail: boolean) => {
    setBusy(path);
    try {
      const r = await api<Issued>(path, { method: "POST", body: { sendEmail } });
      setIssued({ ...r, who });
      void qc.invalidateQueries({ queryKey: ["portal-access", studentId] });
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(null);
    }
  };
  const revoke = async (id: string) => {
    try {
      await api(`tenant/invitations/${id}/revoke`, { method: "POST" });
      toast.success(t("revoked"));
      void qc.invalidateQueries({ queryKey: ["portal-access", studentId] });
    } catch (e) {
      toastError(e);
    }
  };

  if (q.isLoading) return <LoadingBlock rows={3} />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const rows = [
    { key: "student", who: q.data.student.fullName, role: t("student"), hasLogin: q.data.student.hasLogin, invitation: q.data.student.invitation, hasEmail: true, path: `tenant/students/${studentId}/invitations` },
    ...q.data.guardians.map((g) => ({
      key: g.id, who: lang === "bn" && g.fullNameBn ? g.fullNameBn : g.fullName, role: `${t("guardian")} · ${g.phone}`, hasLogin: g.hasLogin, invitation: g.invitation, hasEmail: g.hasEmail,
      path: `tenant/guardians/${g.id}/invitations`,
    })),
  ];

  return (
    <Section title={t("title")}>
      <p className="border-b px-4 py-2 text-xs text-muted-foreground">{t("hint")}</p>
      <ul className="divide-y" aria-label={t("title")}>
        {rows.map((r) => (
          <Row key={r.key} row={r} canManage={canManage} busy={busy === r.path} onInvite={(email) => invite(r.path, r.who, email)} onRevoke={revoke} />
        ))}
      </ul>
      <IssuedDialog issued={issued} onClose={() => setIssued(null)} />
    </Section>
  );
}

function Row({ row, canManage, busy, onInvite, onRevoke }: {
  row: { who: string; role: string; hasLogin: boolean; invitation: InviteState; hasEmail: boolean };
  canManage: boolean; busy: boolean; onInvite: (email: boolean) => void; onRevoke: (id: string) => void;
}) {
  const t = useTranslations("invites");
  const { fmt } = useMoney();
  const [email, setEmail] = useState(false);
  const inv = row.invitation;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-sm">
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{row.who}</span>
        <span className="block text-xs text-muted-foreground">{row.role}</span>
      </span>
      {row.hasLogin ? (
        <Badge variant="success"><UserCheck /> {t("hasLogin")}</Badge>
      ) : inv?.status === "OPEN" ? (
        <Badge variant="info">{t("pending", { date: fmt.date(new Date(inv.expiresAt), "text") })}</Badge>
      ) : (
        <Badge variant="muted">{inv ? t(`status.${inv.status}`) : t("noLogin")}</Badge>
      )}
      {canManage && !row.hasLogin && (
        <span className="flex items-center gap-2">
          {row.hasEmail && (
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Checkbox checked={email} onCheckedChange={(v) => setEmail(v === true)} /> {t("alsoEmail")}
            </label>
          )}
          {inv?.status === "OPEN" && <Button size="sm" variant="ghost" onClick={() => onRevoke(inv.id)}>{t("revoke")}</Button>}
          <Button size="sm" variant={inv?.status === "OPEN" ? "outline" : "default"} disabled={busy} onClick={() => onInvite(email)}>
            {busy ? <Loader2 className="animate-spin" /> : <KeyRound />} {inv?.status === "OPEN" ? t("newLink") : t("invite")}
          </Button>
        </span>
      )}
    </li>
  );
}

function IssuedDialog({ issued, onClose }: { issued: (Issued & { who: string }) | null; onClose: () => void }) {
  const t = useTranslations("invites");
  const { fmt } = useMoney();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!issued) return;
    await navigator.clipboard.writeText(issued.url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <Dialog open={!!issued} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("issuedTitle", { name: issued?.who ?? "" })}</DialogTitle>
          <DialogDescription>{issued && t("issuedHint", { date: fmt.date(new Date(issued.expiresAt), "text") })}</DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <Input readOnly value={issued?.url ?? ""} aria-label={t("link")} className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
          <Button type="button" variant="outline" onClick={() => void copy()}>{copied ? <Check /> : <Copy />} {copied ? t("copied") : t("copy")}</Button>
        </div>
        {issued?.emailed && <p className="text-xs text-muted-foreground">{t("emailed")}</p>}
        <p className="rounded-md bg-warning-subtle px-3 py-2 text-xs text-warning-subtle-foreground">{t("onceOnly")}</p>
        <DialogFooter><Button onClick={onClose}>{t("done")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
