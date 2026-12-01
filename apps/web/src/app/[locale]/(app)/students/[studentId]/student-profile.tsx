"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Lock, Star, Trash2, UserPlus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { bdMobileSchema, GUARDIAN_RELATIONSHIP, STUDENT_TRANSITIONS, type StudentStatus } from "@shikkhadesk/shared";
import { EnrollmentStatusBadge, StudentStatusBadge } from "@/components/app/badges";
import { ErrorBlock, Field, LoadingBlock, PageBody, Section, toastError } from "@/components/app/page";
import { ConfirmDialog } from "@/components/patterns/confirm-dialogs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PortalAccess } from "./portal-access";
import { StudentLoginCard } from "./student-login-card";
import { Textarea } from "@/components/ui/textarea";
import { Link } from "@/i18n/navigation";
import { api, qs } from "@/lib/client/api";
import { localName, useClasses, useYears } from "@/lib/client/refs";
import type { GuardianRef, StudentProfile } from "@/lib/client/types";
import { useToday } from "@/lib/client/today";

export function StudentProfileView({ studentId }: { studentId: string }) {
  const t = useTranslations("students");
  const tt = useTranslations("transcript");
  const ti = useTranslations("invites");
  const lang = useLocale();
  const q = useQuery({ queryKey: ["student", studentId], queryFn: () => api<StudentProfile>(`tenant/students/${studentId}`) });
  if (q.isLoading) return <LoadingBlock rows={10} />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const s = q.data;
  const current = s.enrollments.find((e) => e.status === "ACTIVE");

  return (
    <>
      <div className="flex flex-wrap items-start gap-4 px-4 pt-6 pb-4 lg:px-8">
        <Button variant="ghost" size="icon" asChild aria-label="Back">
          <Link href="/students">
            <ArrowLeft />
          </Link>
        </Button>
        <div className="flex size-14 items-center justify-center rounded-full bg-secondary text-lg font-semibold text-secondary-foreground">
          {s.fullName.split(" ").map((p) => p[0]).slice(0, 2).join("")}
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold">{s.fullName}</h1>
            <StudentStatusBadge status={s.status} />
          </div>
          {s.fullNameBn && <p lang="bn" className="text-muted-foreground">{s.fullNameBn}</p>}
          <p className="text-sm text-muted-foreground">
            <span className="font-mono">{s.studentNo}</span>
            {current && ` · ${current.academicYear.name} · ${localName(lang, current.class)} ${current.section.name} · ${t("roll")} ${current.rollNo ?? "—"} · ${current.section.campus.name}`}
          </p>
        </div>
        {s.canManage && <StatusDialog student={s} />}
      </div>
      <PageBody>
        <Tabs defaultValue="overview">
          <TabsList>
            <TabsTrigger value="overview">{t("overview")}</TabsTrigger>
            <TabsTrigger value="guardians">{t("guardians")}</TabsTrigger>
            <TabsTrigger value="enrollments">{t("enrollmentHistory")}</TabsTrigger>
            <TabsTrigger value="history">{t("statusHistory")}</TabsTrigger>
            {s.canManage && <TabsTrigger value="portal">{ti("tab")}</TabsTrigger>}
            <TabsTrigger value="results">{tt("results")} · {tt("attendance")}</TabsTrigger>
          </TabsList>
          <TabsContent value="overview" className="mt-4 grid gap-4 lg:grid-cols-2">
            <Section title={t("overview")}>
              <dl className="grid grid-cols-[10rem_1fr] gap-x-4 gap-y-2 p-4 text-sm">
                {[
                  [t("dob"), s.dateOfBirth],
                  [t("gender"), t(`genders.${s.gender as "MALE"}`)],
                  [t("bloodGroup"), s.bloodGroup ?? "—"],
                  [t("religion"), s.religion ? t(`religions.${s.religion as "ISLAM"}`) : "—"],
                  [t("admissionDate"), s.admissionDate],
                  [t("presentAddress"), s.presentAddress ?? "—"],
                ].map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
                <dt className="text-muted-foreground">{t("birthRegNo")}</dt>
                <dd>
                  {s.canManage ? (
                    <span className="font-mono">{s.birthRegNo ?? "—"}</span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <Lock className="size-3" /> {t("sensitive")}
                    </span>
                  )}
                </dd>
              </dl>
            </Section>
            <Section title={t("emergency")}>
              <ul className="divide-y text-sm">
                {s.emergencyContacts.length ? (
                  s.emergencyContacts.map((c) => (
                    <li key={c.id} className="flex justify-between gap-2 px-4 py-2.5">
                      <span>
                        {c.name} <span className="text-muted-foreground">· {c.relationship}</span>
                      </span>
                      <a className="font-mono text-primary" href={`tel:${c.phone}`}>{c.phone}</a>
                    </li>
                  ))
                ) : (
                  <li className="px-4 py-6 text-center text-muted-foreground">—</li>
                )}
              </ul>
            </Section>
          </TabsContent>
          <TabsContent value="guardians" className="mt-4">
            <GuardiansTab student={s} />
          </TabsContent>
          <TabsContent value="enrollments" className="mt-4">
            <Section title={t("enrollmentHistory")}>
              <ol className="divide-y">
                {s.enrollments.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm">
                    <span className="w-14 font-semibold">{e.academicYear.name}</span>
                    <span className="flex-1">
                      {localName(lang, e.class)} · {t("section")} {e.section.name} · {t("roll")} {e.rollNo ?? "—"}
                      <span className="block text-xs text-muted-foreground">
                        {e.section.campus.name} · {e.enrolledOn} → {e.endedOn ?? "…"}
                      </span>
                    </span>
                    <EnrollmentStatusBadge status={e.status} />
                  </li>
                ))}
              </ol>
            </Section>
          </TabsContent>
          <TabsContent value="portal" className="mt-4 space-y-4">
            <StudentLoginCard studentId={s.id} name={s.fullName} />
            <PortalAccess studentId={s.id} canManage={s.canManage} />
          </TabsContent>
          <TabsContent value="results" className="mt-4">
            <ResultsAndAttendance studentId={s.id} />
          </TabsContent>
          <TabsContent value="history" className="mt-4">
            <Section title={t("statusHistory")}>
              <ol className="divide-y">
                {s.statusHistory.map((h) => (
                  <li key={h.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                    <span className="w-24 font-mono text-xs text-muted-foreground">{h.effectiveDate}</span>
                    {h.fromStatus && <StudentStatusBadge status={h.fromStatus} />}
                    {h.fromStatus && "→"}
                    <StudentStatusBadge status={h.toStatus} />
                    <span className="flex-1 text-muted-foreground">{h.reason}</span>
                  </li>
                ))}
              </ol>
            </Section>
          </TabsContent>
        </Tabs>
      </PageBody>
    </>
  );
}

/** FR-028: only allowed transitions are offered; leaving ACTIVE closes the enrollment server-side. */
function StatusDialog({ student }: { student: StudentProfile }) {
  const t = useTranslations("students");
  const tc = useTranslations("common");
  const lang = useLocale();
  const qc = useQueryClient();
  const years = useYears();
  const classes = useClasses();
  const [open, setOpen] = useState(false);
  const today = useToday();
  const [state, setV] = useState({ status: "", reason: "", effectiveDate: "", academicYearId: "", classId: "", sectionId: "" });
  const v = { ...state, effectiveDate: state.effectiveDate || today };
  const options = STUDENT_TRANSITIONS[student.status as StudentStatus] ?? [];
  const sections = useMemo(() => classes.data?.find((c) => c.id === v.classId)?.sections ?? [], [classes.data, v.classId]);
  const m = useMutation({
    mutationFn: () =>
      api(`tenant/students/${student.id}/status`, {
        method: "POST",
        body: {
          status: v.status,
          reason: v.reason,
          effectiveDate: v.effectiveDate,
          ...(v.status === "ACTIVE" ? { enrollment: { academicYearId: v.academicYearId, classId: v.classId, sectionId: v.sectionId } } : {}),
        },
      }),
    onSuccess: () => {
      toast.success(tc("saved"));
      setOpen(false);
      void qc.invalidateQueries({ queryKey: ["student", student.id] });
      void qc.invalidateQueries({ queryKey: ["students"] });
    },
    onError: toastError,
  });
  if (!options.length) return null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">{t("changeStatus")}</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("changeStatus")}</DialogTitle>
          <DialogDescription>{t("transitionHint")}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
          <Field id="st" label={tc("status")} required>
            <Select value={v.status} onValueChange={(x) => setV({ ...v, status: x })}>
              <SelectTrigger id="st" className="w-full">
                <SelectValue placeholder="—" />
              </SelectTrigger>
              <SelectContent>
                {options.map((o) => (
                  <SelectItem key={o} value={o}>
                    {t(`statuses.${o}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {v.status === "ACTIVE" && (
            <div className="grid gap-3 sm:grid-cols-3">
              <Select value={v.academicYearId} onValueChange={(x) => setV({ ...v, academicYearId: x })}>
                <SelectTrigger aria-label={t("year")} className="w-full"><SelectValue placeholder={t("year")} /></SelectTrigger>
                <SelectContent>{years.data?.map((y) => <SelectItem key={y.id} value={y.id}>{y.name}</SelectItem>)}</SelectContent>
              </Select>
              <Select value={v.classId} onValueChange={(x) => setV({ ...v, classId: x, sectionId: "" })}>
                <SelectTrigger aria-label={t("class")} className="w-full"><SelectValue placeholder={t("class")} /></SelectTrigger>
                <SelectContent>{classes.data?.map((c) => <SelectItem key={c.id} value={c.id}>{localName(lang, c)}</SelectItem>)}</SelectContent>
              </Select>
              <Select value={v.sectionId} onValueChange={(x) => setV({ ...v, sectionId: x })}>
                <SelectTrigger aria-label={t("section")} className="w-full"><SelectValue placeholder={t("section")} /></SelectTrigger>
                <SelectContent>{sections.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          <Field id="ed" label={t("effectiveDate")} required>
            <Input id="ed" type="date" value={v.effectiveDate} onChange={(e) => setV({ ...v, effectiveDate: e.target.value })} />
          </Field>
          <Field id="rs" label={t("reason")} required hint={t("reasonHint")}>
            <Textarea id="rs" value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>{tc("cancel")}</Button>
            <Button type="submit" disabled={!v.status || v.reason.trim().length < 5 || m.isPending}>{tc("save")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function GuardiansTab({ student }: { student: StudentProfile }) {
  const t = useTranslations("students");
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["student", student.id] });
  const primary = useMutation({ mutationFn: (gid: string) => api(`tenant/students/${student.id}/guardians/${gid}/primary`, { method: "POST" }), onSuccess: refresh, onError: toastError });
  const remove = useMutation({ mutationFn: (gid: string) => api(`tenant/students/${student.id}/guardians/${gid}`, { method: "DELETE" }), onSuccess: refresh, onError: toastError });
  return (
    <Section title={t("guardians")} actions={student.canManage && <LinkGuardianDialog studentId={student.id} />}>
      <ul className="divide-y">
        {student.guardians.map((g) => (
          <li key={g.id} className="flex flex-wrap items-start gap-3 px-4 py-3 text-sm">
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="font-medium">
                {g.guardian.fullName} {g.isPrimary && <Badge variant="secondary" className="ml-1"><Star /> {t("primaryGuardian")}</Badge>}
              </p>
              <p className="text-muted-foreground">
                {t(`relationships.${g.relationship as "FATHER"}`)} · <a className="font-mono text-primary" href={`tel:${g.guardian.phone}`}>{g.guardian.phone}</a>
                {g.guardian.occupation && ` · ${g.guardian.occupation}`}
              </p>
              {!!g.guardian.students?.length && (
                <p className="text-xs">
                  {t("siblings")}:{" "}
                  {g.guardian.students.map((x, i) => (
                    <span key={x.student.id}>
                      {i > 0 && ", "}
                      <Link className="text-primary underline-offset-2 hover:underline" href={`/students/${x.student.id}`}>{x.student.fullName}</Link>
                    </span>
                  ))}
                </p>
              )}
            </div>
            {student.canManage && (
              <div className="flex gap-1">
                {!g.isPrimary && <Button size="sm" variant="ghost" onClick={() => primary.mutate(g.guardian.id)}>{t("makePrimary")}</Button>}
                {student.guardians.length > 1 && (
                  <ConfirmDialog
                    trigger={<Button size="icon-sm" variant="ghost" aria-label={t("remove")}><Trash2 /></Button>}
                    title={`${t("remove")}: ${g.guardian.fullName}?`}
                    description={t("removeGuardianNote")}
                    actionLabel={t("remove")}
                    onConfirm={() => remove.mutate(g.guardian.id)}
                  />
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function LinkGuardianDialog({ studentId }: { studentId: string }) {
  const t = useTranslations("students");
  const tc = useTranslations("common");
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ phone: "", name: "", relationship: "MOTHER" });
  const [found, setFound] = useState<GuardianRef | null | undefined>(undefined);
  const lookup = async () => {
    const p = bdMobileSchema.safeParse(v.phone);
    if (!p.success) return setFound(undefined);
    setFound(await api<GuardianRef | null>(`tenant/guardians/lookup${qs({ phone: p.data })}`).catch(() => null));
  };
  const m = useMutation({
    mutationFn: () =>
      api(`tenant/students/${studentId}/guardians`, {
        method: "POST",
        body: found ? { guardianId: found.id, relationship: v.relationship } : { guardian: { fullName: v.name, phone: v.phone }, relationship: v.relationship },
      }),
    onSuccess: () => {
      setOpen(false);
      setV({ phone: "", name: "", relationship: "MOTHER" });
      setFound(undefined);
      void qc.invalidateQueries({ queryKey: ["student", studentId] });
    },
    onError: toastError,
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline"><UserPlus /> {t("addGuardian")}</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("addGuardian")}</DialogTitle>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
          <Field id="gp" label={tc("phone")} required>
            <Input id="gp" inputMode="tel" value={v.phone} onChange={(e) => { setV({ ...v, phone: e.target.value }); setFound(undefined); }} onBlur={lookup} placeholder="01XXXXXXXXX" />
          </Field>
          {found && <p className="rounded-lg bg-info-subtle p-3 text-sm text-info-subtle-foreground">{t("lookupFound", { name: found.fullName, count: found.students?.length ?? 0 })} {t("linkedTo", { name: found.fullName })}</p>}
          {found === null && (
            <Field id="gn" label={tc("name")} required>
              <Input id="gn" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
            </Field>
          )}
          <Field id="gr" label={t("relationship")} required>
            <Select value={v.relationship} onValueChange={(x) => setV({ ...v, relationship: x })}>
              <SelectTrigger id="gr" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{GUARDIAN_RELATIONSHIP.map((r) => <SelectItem key={r} value={r}>{t(`relationships.${r}`)}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>{tc("cancel")}</Button>
            <Button type="submit" disabled={found === undefined || (found === null && v.name.trim().length < 2) || m.isPending}>{tc("add")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Attendance (current year) + published results with links to printable mark sheets. */
function ResultsAndAttendance({ studentId }: { studentId: string }) {
  const tt = useTranslations("transcript");
  const ta = useTranslations("attendance");
  const ts = useTranslations("attendance.statuses");
  const lang = useLocale();
  const att = useQuery({ queryKey: ["student-att", studentId], queryFn: () => api<{ academicYear: { name: string }; present: number; absent: number; late: number; excused: number; percent: number | null } | null>(`tenant/attendance/students/${studentId}`) });
  const res = useQuery({ queryKey: ["transcript", studentId, undefined], queryFn: () => api<{ transcripts: { resultId: string; gpa: number; letter: string; isPass: boolean; status: string; exam: { id: string; name: string; nameBn: string | null }; class: { name: string } }[] }>(`tenant/students/${studentId}/transcript`) });
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Section title={`${tt("attendance")}${att.data ? ` · ${att.data.academicYear.name}` : ""}`}>
        {att.isLoading ? <LoadingBlock rows={2} /> : !att.data ? <p className="p-4 text-sm text-muted-foreground">—</p> : (
          <div className="grid grid-cols-5 gap-2 p-4 text-center text-sm">
            {(["PRESENT", "ABSENT", "LATE", "EXCUSED"] as const).map((k) => (
              <div key={k} className="rounded-lg border p-2">
                <p className="text-lg font-semibold tabular-nums">{att.data![k.toLowerCase() as "present"]}</p>
                <p className="text-xs text-muted-foreground">{ts(k)}</p>
              </div>
            ))}
            <div className="rounded-lg border p-2">
              <p className="text-lg font-semibold tabular-nums">{att.data.percent == null ? "—" : `${att.data.percent}%`}</p>
              <p className="text-xs text-muted-foreground">{ta("percent")}</p>
            </div>
          </div>
        )}
      </Section>
      <Section title={tt("results")}>
        {res.isLoading ? <LoadingBlock rows={2} /> : !res.data?.transcripts.length ? <p className="p-4 text-sm text-muted-foreground">{tt("none")}</p> : (
          <ul className="divide-y text-sm">
            {res.data.transcripts.map((r) => (
              <li key={r.resultId}>
                <Link href={`/students/${studentId}/transcript?exam=${r.exam.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-accent">
                  <span className="flex-1">{lang === "bn" && r.exam.nameBn ? r.exam.nameBn : r.exam.name} <span className="text-muted-foreground">· {r.class.name}</span></span>
                  <span className="tabular-nums">{tt("gpa")} {r.gpa.toFixed(2)}</span>
                  <Badge variant={r.isPass ? "success" : "destructive"} className="font-mono">{r.letter}</Badge>
                  {r.status !== "PUBLISHED" && <Badge variant="warning">{r.status}</Badge>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
