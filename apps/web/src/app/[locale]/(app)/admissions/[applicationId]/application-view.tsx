"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, FileUp, GraduationCap, RotateCcw, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { ADMISSION_TRANSITIONS, type AdmissionStatus } from "@shikkhadesk/shared";
import { ErrorBlock, Field, LoadingBlock, PageBody, PageHeader, Section, toastError } from "@/components/app/page";
import { FormDialog } from "@/components/app/simple-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Link, useRouter } from "@/i18n/navigation";
import { api } from "@/lib/client/api";
import { useMoney } from "@/lib/client/finance";
import { localName } from "@/lib/client/refs";
import { useToday } from "@/lib/client/today";
import { fileUrl, uploadFile } from "@/lib/client/upload";
import { cn } from "@/lib/utils";
import { AdmissionBadge } from "../admissions";

interface Detail {
  id: string; number: string; status: AdmissionStatus; source: string; fullName: string; fullNameBn: string | null; dateOfBirth: string; gender: string;
  birthRegNo: string | null; previousSchool: string | null; previousResult: string | null; address: string | null;
  guardianName: string; guardianPhone: string; guardianEmail: string | null; guardianRelationship: string; submittedAt: string; decisionNote: string | null;
  class: { id: string; name: string; nameBn: string | null; sections: { id: string; name: string; capacity: number | null; campus: { id: string; name: string } }[] };
  academicYear: { name: string }; campus: { name: string } | null; student: { id: string; studentNo: string } | null;
  documents: { id: string; kind: string; required: boolean; status: string; note: string | null; verifiedAt: string | null; file: { id: string; fileName: string } | null }[];
  history: { id: string; fromStatus: string | null; toStatus: string; note: string | null; changedAt: string; changedByName: string | null }[];
  docsReady: boolean; can: { manage: boolean; convert: boolean };
}

export function ApplicationView({ id }: { id: string }) {
  const t = useTranslations("admissions");
  const ts = useTranslations("students");
  const tc = useTranslations("common");
  const lang = useLocale();
  const { fmt } = useMoney();
  const q = useQuery({ queryKey: ["admission", id], queryFn: () => api<Detail>(`tenant/admissions/${id}`) });
  if (q.isLoading) return <LoadingBlock rows={10} />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const next = ADMISSION_TRANSITIONS[d.status];
  const required = d.documents.filter((x) => x.required);

  return (
    <>
      <PageHeader
        title={d.fullName}
        description={<span className="flex flex-wrap items-center gap-2"><AdmissionBadge status={d.status} /> <span className="font-mono text-xs">{d.number}</span> · {localName(lang, d.class)} · {d.academicYear.name}</span>}
        actions={
          <>
            <Button variant="ghost" size="sm" asChild><Link href="/admissions"><ArrowLeft /> {tc("back")}</Link></Button>
            {d.can.manage && next.map((to) => <TransitionDialog key={to} app={d} to={to} />)}
            {d.status === "ENROLLED" && d.student ? (
              <Button size="sm" asChild><Link href={`/students/${d.student.id}`}><GraduationCap /> {t("openStudent")}</Link></Button>
            ) : d.can.manage && d.status === "ACCEPTED" ? (
              <ConvertDialog app={d} />
            ) : null}
          </>
        }
      />
      <PageBody>
        {d.status === "ENROLLED" && d.student && <p className="rounded-lg border border-emerald-500/40 bg-emerald-500/5 px-4 py-3 text-sm">{t("enrolled", { studentNo: d.student.studentNo })}</p>}
        {d.status === "ACCEPTED" && !d.can.convert && <p className="rounded-lg border border-amber-500/40 bg-amber-500/5 px-4 py-3 text-sm">{t("convertBlocked")}</p>}
        <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
          <div className="space-y-6">
            <Section title={t("applicant")}>
              <dl className="grid gap-x-6 gap-y-3 p-4 text-sm sm:grid-cols-2">
                {[
                  [t("dob"), d.dateOfBirth], [t("gender"), ts(`genders.${d.gender}` as "genders.MALE")], [t("birthReg"), d.birthRegNo], [t("previousSchool"), d.previousSchool],
                  [t("previousResult"), d.previousResult], [t("address"), d.address], [t("guardianName"), `${d.guardianName} (${ts(`relationships.${d.guardianRelationship}` as "relationships.FATHER")})`],
                  [t("guardianPhone"), d.guardianPhone], [t("guardianEmail"), d.guardianEmail], [t("source"), t(`sources.${d.source}` as "sources.ONLINE")],
                ].map(([k, val]) => (
                  <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd>{val || "—"}</dd></div>
                ))}
              </dl>
            </Section>
            <Section title={t("checklist")} actions={<span className="text-xs text-muted-foreground">{t("docsProgress", { verified: required.filter((x) => x.status === "VERIFIED").length, required: required.length })}</span>}>
              <ul className="divide-y">
                {d.documents.map((doc) => <DocumentRow key={doc.id} appId={d.id} doc={doc} editable={d.can.manage && !["ENROLLED", "REJECTED", "WITHDRAWN"].includes(d.status)} />)}
              </ul>
            </Section>
          </div>
          <Section title={t("history")}>
            <ol className="space-y-4 p-4">
              {d.history.map((h) => (
                <li key={h.id} className="relative border-l-2 pl-4">
                  <span className="absolute top-1 -left-[5px] size-2 rounded-full bg-primary" />
                  <AdmissionBadge status={h.toStatus} />
                  {h.note && <p className="mt-1 text-sm">{h.note}</p>}
                  <p className="mt-0.5 text-xs text-muted-foreground">{fmt.date(new Date(h.changedAt), "text")}{h.changedByName ? ` · ${h.changedByName}` : ""}</p>
                </li>
              ))}
            </ol>
          </Section>
        </div>
      </PageBody>
    </>
  );
}

function DocumentRow({ appId, doc, editable }: { appId: string; doc: Detail["documents"][number]; editable: boolean }) {
  const t = useTranslations("admissions");
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const save = async (status: string, fileId?: string) => {
    setBusy(true);
    try {
      await api(`tenant/admissions/${appId}/documents/${doc.id}`, { method: "PATCH", body: { status, ...(fileId ? { fileId } : {}) } });
      void qc.invalidateQueries({ queryKey: ["admission", appId] });
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try {
      const fileId = await uploadFile("ADMISSION_DOCUMENT", f);
      await save(doc.status, fileId);
    } catch (e) {
      toastError(e);
      setBusy(false);
    }
  };
  const tone = doc.status === "VERIFIED" ? "text-emerald-700 dark:text-emerald-400" : doc.status === "REJECTED" ? "text-red-700 dark:text-red-400" : "text-muted-foreground";
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
      <span className="min-w-0 flex-1">
        <span className="font-medium">{t(`docKinds.${doc.kind}` as "docKinds.PHOTO")}</span>
        {doc.required && <Badge variant="outline" className="ml-2 text-[10px]">{t("required")}</Badge>}
        {doc.file && (
          <button className="ml-2 text-xs text-primary underline-offset-4 hover:underline" onClick={async () => window.open(await fileUrl(doc.file!.id), "_blank", "noopener")}>
            {t("viewFile")}
          </button>
        )}
      </span>
      <span className={cn("text-xs font-medium", tone)}>{t(`docStatuses.${doc.status}` as "docStatuses.PENDING")}</span>
      {editable && (
        <span className="flex gap-1">
          <label className={cn("inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs hover:bg-accent", busy && "pointer-events-none opacity-50")}>
            <FileUp className="size-3.5" /> {t("upload")}
            <input type="file" className="sr-only" accept="application/pdf,image/png,image/jpeg" onChange={(e) => void onFile(e.target.files?.[0])} />
          </label>
          {doc.status !== "VERIFIED" && <Button size="sm" variant="outline" className="h-7" disabled={busy} onClick={() => void save("VERIFIED")}><Check /> {t("verify")}</Button>}
          {doc.status === "PENDING" && <Button size="sm" variant="ghost" className="h-7" disabled={busy} onClick={() => void save("REJECTED")}><X /> {t("rejectDoc")}</Button>}
          {doc.status !== "PENDING" && <Button size="sm" variant="ghost" className="h-7" disabled={busy} aria-label={t("reset")} onClick={() => void save("PENDING")}><RotateCcw /></Button>}
        </span>
      )}
    </li>
  );
}

function TransitionDialog({ app, to }: { app: Detail; to: AdmissionStatus }) {
  const t = useTranslations("admissions");
  const qc = useQueryClient();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const danger = to === "REJECTED" || to === "WITHDRAWN";
  const submit = async () => {
    if (note.trim().length < 3) return setError(t("noteHint")), false;
    setPending(true);
    try {
      await api(`tenant/admissions/${app.id}/transition`, { method: "POST", body: { to, note } });
      void qc.invalidateQueries({ queryKey: ["admission", app.id] });
      void qc.invalidateQueries({ queryKey: ["admissions"] });
      return true;
    } catch (e) {
      toastError(e);
      return false;
    } finally {
      setPending(false);
    }
  };
  return (
    <FormDialog
      trigger={<Button size="sm" variant={danger ? "ghost" : "outline"} className={cn(danger && "text-destructive")}>{t(`actions.${to}` as "actions.SHORTLISTED")}</Button>}
      title={`${t(`actions.${to}` as "actions.SHORTLISTED")} — ${app.fullName}`}
      submitLabel={t(`actions.${to}` as "actions.SHORTLISTED")}
      onSubmit={submit}
      pending={pending}
    >
      <Field id={`tr-${to}`} label={t("note")} hint={t("noteHint")} error={error} required>
        <Textarea id={`tr-${to}`} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </FormDialog>
  );
}

function ConvertDialog({ app }: { app: Detail }) {
  const t = useTranslations("admissions");
  const tc = useTranslations("common");
  const lang = useLocale();
  const qc = useQueryClient();
  const router = useRouter();
  const today = useToday();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ sectionId: app.class.sections[0]?.id ?? "", rollNo: "", admissionDate: "" });
  const [pending, setPending] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPending(true);
    try {
      const r = await api<{ studentId: string; studentNo: string }>(`tenant/admissions/${app.id}/convert`, {
        method: "POST",
        body: { sectionId: v.sectionId, rollNo: v.rollNo ? Number(v.rollNo) : null, admissionDate: v.admissionDate || today },
      });
      toast.success(t("enrolled", { studentNo: r.studentNo }));
      void qc.invalidateQueries({ queryKey: ["admission", app.id] });
      router.push(`/students/${r.studentId}`);
    } catch (err) {
      toastError(err);
    } finally {
      setPending(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" disabled={!app.can.convert}><GraduationCap /> {t("convert")}</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("convertTitle", { name: app.fullName })}</DialogTitle>
          <DialogDescription asChild>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              <li>{t("convertImpact1", { klass: localName(lang, app.class) })}</li>
              <li>{t("convertImpact2")}</li>
              <li>{t("convertImpact3")}</li>
            </ul>
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field id="cv-sec" label={t("section")} className="sm:col-span-3">
              <Select value={v.sectionId} onValueChange={(x) => setV({ ...v, sectionId: x })}>
                <SelectTrigger id="cv-sec" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{app.class.sections.map((s) => <SelectItem key={s.id} value={s.id}>{s.name} · {s.campus.name}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field id="cv-roll" label={t("roll")}><Input id="cv-roll" inputMode="numeric" value={v.rollNo} onChange={(e) => setV({ ...v, rollNo: e.target.value.replace(/\D/g, "") })} /></Field>
            <Field id="cv-date" label={t("admissionDate")} className="sm:col-span-2"><Input id="cv-date" type="date" value={v.admissionDate || today} onChange={(e) => setV({ ...v, admissionDate: e.target.value })} /></Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>{tc("cancel")}</Button>
            <Button type="submit" disabled={pending || !v.sectionId}>{pending ? tc("saving") : t("convert")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
