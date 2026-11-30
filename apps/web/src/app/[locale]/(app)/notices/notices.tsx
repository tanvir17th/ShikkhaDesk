"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Megaphone, Pin, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { ANNOUNCEMENT_AUDIENCE } from "@shikkhadesk/shared";
import { EmptyBlock, ErrorBlock, Field, LoadingBlock, PageBody, PageHeader, toastError } from "@/components/app/page";
import { FormDialog } from "@/components/app/simple-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/client/api";
import { useMoney } from "@/lib/client/finance";
import { localName, useClasses } from "@/lib/client/refs";
import { useCan, useInstitutionId } from "@/lib/client/session";

interface Notice {
  id: string; title: string; body: string; audience: string; pinned: boolean; publishedAt: string; expiresAt: string | null;
  class: { name: string; nameBn: string | null } | null; section: { name: string } | null; authorName?: string | null; recipients?: number;
}

/** FR-070 – FR-072: everyone reads the notices meant for them; managers also publish. */
export function Notices() {
  const t = useTranslations("notices");
  const can = useCan();
  const q = useQuery({ queryKey: ["announcements"], queryFn: () => api<Notice[]>("tenant/announcements") });
  return (
    <>
      <PageHeader title={t("title")} actions={can("communication.send") && <ComposeDialog />} />
      <PageBody className="max-w-3xl">
        {q.isLoading ? <LoadingBlock /> : q.error ? <ErrorBlock error={q.error} onRetry={() => q.refetch()} /> : !q.data?.length ? (
          <EmptyBlock>{t("none")}</EmptyBlock>
        ) : (
          <ul className="space-y-3">
            {q.data.map((n) => (
              <li key={n.id}>
                <Link href={`/notices/${n.id}`} className="block rounded-xl border bg-card p-4 hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                  <NoticeMeta n={n} />
                  <h2 className="mt-1 font-semibold">{n.title}</h2>
                  <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{n.body}</p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </PageBody>
    </>
  );
}

function NoticeMeta({ n }: { n: Notice }) {
  const t = useTranslations("notices");
  const lang = useLocale();
  const { fmt } = useMoney();
  return (
    <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      {n.pinned && <Badge variant="outline" className="gap-1"><Pin className="size-3" /> {t("pinnedBadge")}</Badge>}
      <Badge variant="secondary">{t(`audiences.${n.audience}` as "audiences.EVERYONE")}{n.class ? ` · ${localName(lang, n.class)}${n.section ? ` ${n.section.name}` : ""}` : ""}</Badge>
      <span>{fmt.date(new Date(n.publishedAt), "text")}</span>
      {n.authorName && <span>· {t("by", { name: n.authorName })}</span>}
      {n.recipients !== undefined && <span>· {t("recipients", { count: n.recipients })}</span>}
    </p>
  );
}

export function NoticeView({ id }: { id: string }) {
  const tc = useTranslations("common");
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["announcement", id],
    queryFn: async () => {
      const r = await api<Notice>(`tenant/announcements/${id}`);
      void qc.invalidateQueries({ queryKey: ["notifications"] }); // opening marks it read
      return r;
    },
  });
  return (
    <PageBody className="max-w-3xl pt-6">
      <Button variant="ghost" size="sm" asChild><Link href="/notices"><ArrowLeft /> {tc("back")}</Link></Button>
      {q.isLoading ? <LoadingBlock /> : q.error || !q.data ? <ErrorBlock error={q.error} /> : (
        <article className="rounded-xl border bg-card p-6">
          <NoticeMeta n={q.data} />
          <h1 className="mt-2 flex items-start gap-2 text-xl font-semibold"><Megaphone className="mt-1 size-5 shrink-0 text-primary" /> {q.data.title}</h1>
          <p className="prose-text mt-4 text-sm whitespace-pre-line">{q.data.body}</p>
        </article>
      )}
    </PageBody>
  );
}

function ComposeDialog() {
  const t = useTranslations("notices");
  const lang = useLocale();
  const qc = useQueryClient();
  const { institution } = useInstitutionId();
  const classes = useClasses();
  const [v, setV] = useState({ title: "", body: "", audience: "EVERYONE", classId: "", sectionId: "", pinned: false, expiresAt: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const sections = classes.data?.find((c) => c.id === v.classId)?.sections ?? [];
  const submit = async () => {
    if (!v.title.trim() || !v.body.trim()) return setErrors({ title: v.title.trim() ? "" : "Required", body: v.body.trim() ? "" : "Required" }), false;
    setPending(true);
    try {
      const r = await api<{ recipients: number }>("tenant/announcements", {
        method: "POST",
        body: { institutionId: institution!.id, title: v.title, body: v.body, audience: v.audience, classId: v.classId || null, sectionId: v.sectionId || null, pinned: v.pinned, expiresAt: v.expiresAt || null },
      });
      toast.success(t("published", { count: r.recipients }));
      void qc.invalidateQueries({ queryKey: ["announcements"] });
      setV({ title: "", body: "", audience: "EVERYONE", classId: "", sectionId: "", pinned: false, expiresAt: "" });
      return true;
    } catch (e) {
      toastError(e);
      return false;
    } finally {
      setPending(false);
    }
  };
  return (
    <FormDialog wide trigger={<Button size="sm"><Plus /> {t("new")}</Button>} title={t("new")} submitLabel={t("publish")} onSubmit={submit} pending={pending}>
      <Field id="n-title" label={t("titleField")} error={errors.title} required><Input id="n-title" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
      <Field id="n-body" label={t("body")} error={errors.body} required><Textarea id="n-body" rows={5} value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} /></Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field id="n-aud" label={t("audience")}>
          <Select value={v.audience} onValueChange={(a) => setV({ ...v, audience: a, ...(a === "STAFF" ? { classId: "", sectionId: "" } : {}) })}>
            <SelectTrigger id="n-aud" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{ANNOUNCEMENT_AUDIENCE.map((a) => <SelectItem key={a} value={a}>{t(`audiences.${a}`)}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        <Field id="n-class" label={t("class")}>
          <Select disabled={v.audience === "STAFF"} value={v.classId || "all"} onValueChange={(c) => setV({ ...v, classId: c === "all" ? "" : c, sectionId: "" })}>
            <SelectTrigger id="n-class" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("allClasses")}</SelectItem>
              {classes.data?.map((c) => <SelectItem key={c.id} value={c.id}>{localName(lang, c)}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
        <Field id="n-section" label={t("section")}>
          <Select disabled={!v.classId} value={v.sectionId || "all"} onValueChange={(c) => setV({ ...v, sectionId: c === "all" ? "" : c })}>
            <SelectTrigger id="n-section" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("allSections")}</SelectItem>
              {sections.map((s) => <SelectItem key={s.id} value={s.id}>{s.name} · {s.campus.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
      </div>
      <div className="flex flex-wrap items-end gap-6">
        <label className="flex items-center gap-2 text-sm"><Switch checked={v.pinned} onCheckedChange={(c) => setV({ ...v, pinned: c })} /> {t("pinned")}</label>
        <Field id="n-exp" label={t("expires")}><Input id="n-exp" type="date" value={v.expiresAt} onChange={(e) => setV({ ...v, expiresAt: e.target.value })} /></Field>
      </div>
    </FormDialog>
  );
}
