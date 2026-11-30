"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Calculator, Check, FileText, Loader2, Lock } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { RESULT_STATUS, RESULT_TRANSITIONS, type ResultStatus } from "@shikkhadesk/shared";
import { EmptyBlock, ErrorBlock, Field, LoadingBlock, PageBody, Section, toastError } from "@/components/app/page";
import { ResultStatusBadge } from "@/components/app/result-badge";
import { CriticalConfirmDialog, ReasonDialog } from "@/components/patterns/confirm-dialogs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Link } from "@/i18n/navigation";
import { api, ApiError, qs } from "@/lib/client/api";
import { localName } from "@/lib/client/refs";
import type { ExamClassDetail, MarksSheet, ResultRow } from "@/lib/client/types";
import { useSession } from "@/lib/client/session";
import { useUrlState } from "@/lib/client/url-state";
import { cn } from "@/lib/utils";

export function ExamClassView({ examClassId }: { examClassId: string }) {
  const t = useTranslations("exams");
  const lang = useLocale();
  const q = useQuery({ queryKey: ["exam-class", examClassId], queryFn: () => api<ExamClassDetail>(`tenant/exam-classes/${examClassId}`) });
  if (q.isLoading) return <LoadingBlock rows={10} />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const ec = q.data;
  return (
    <>
      <div className="flex flex-wrap items-start gap-3 px-4 pt-6 pb-4 lg:px-8">
        <Button variant="ghost" size="icon" asChild aria-label="Back">
          <Link href="/exams"><ArrowLeft /></Link>
        </Button>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold">{lang === "bn" && ec.exam.nameBn ? ec.exam.nameBn : ec.exam.name} · {localName(lang, ec.class)}</h1>
            <ResultStatusBadge status={ec.resultStatus} />
          </div>
          <p className="text-sm text-muted-foreground">
            {ec.exam.academicYear.name} · {ec.exam.startDate} → {ec.exam.endDate} · {t("studentsCount", { count: ec.students })} ·{" "}
            <span className="font-medium">{t("pinned", { scale: ec.grading.scale, version: ec.grading.version })}</span>
          </p>
        </div>
      </div>
      <PageBody>
        <WorkflowBar ec={ec} />
        <Tabs defaultValue={ec.resultStatus === "DRAFT" ? "marks" : "results"}>
          <TabsList>
            <TabsTrigger value="marks">{t("marksEntry")}</TabsTrigger>
            <TabsTrigger value="results">{t("results")}</TabsTrigger>
            {ec.resultStatus === "PUBLISHED" && <TabsTrigger value="revisions">{t("revisions")}</TabsTrigger>}
          </TabsList>
          <TabsContent value="marks" className="mt-4"><MarksTab ec={ec} /></TabsContent>
          <TabsContent value="results" className="mt-4"><ResultsTab ec={ec} /></TabsContent>
          {ec.resultStatus === "PUBLISHED" && <TabsContent value="revisions" className="mt-4"><RevisionsTab ec={ec} /></TabsContent>}
        </Tabs>
      </PageBody>
    </>
  );
}

// ── Workflow (FR-058) ─────────────────────────────────────────────────────────
function WorkflowBar({ ec }: { ec: ExamClassDetail }) {
  const t = useTranslations("exams");
  const qc = useQueryClient();
  const status = ec.resultStatus as ResultStatus;
  const go = useMutation({
    mutationFn: ({ to, reason }: { to: ResultStatus; reason?: string }) => api(`tenant/exam-classes/${ec.id}/transition`, { method: "POST", body: { to, reason } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["exam-class", ec.id] });
      void qc.invalidateQueries({ queryKey: ["exam-results", ec.id] });
      void qc.invalidateQueries({ queryKey: ["exams"] });
    },
    onError: toastError,
  });
  const next = RESULT_TRANSITIONS[status];
  const idx = RESULT_STATUS.indexOf(status);
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3">
      <ol className="flex flex-wrap items-center gap-1 text-xs" aria-label={t("workflowHint")}>
        {RESULT_STATUS.map((s, i) => (
          <li key={s} className="flex items-center gap-1">
            <span className={cn("flex items-center gap-1 rounded-full px-2.5 py-1 font-medium", i < idx ? "bg-success-subtle text-success-subtle-foreground" : i === idx ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")} aria-current={i === idx ? "step" : undefined}>
              {i < idx && <Check className="size-3" />}
              {t(`statuses.${s}`)}
            </span>
            {i < RESULT_STATUS.length - 1 && <span className="text-muted-foreground">→</span>}
          </li>
        ))}
      </ol>
      <div className="ml-auto flex flex-wrap gap-2">
        {next.includes("DRAFT") && ec.can.approve && (
          <ReasonDialog
            trigger={<Button size="sm" variant="ghost">{t("reopen")}</Button>}
            title={t("reopenTitle")}
            description={t("reopenHint")}
            actionLabel={t("reopen")}
            onConfirm={(reason) => go.mutate({ to: "DRAFT", reason })}
          />
        )}
        {next.includes("REVIEWED") && ec.can.approve && <Button size="sm" variant="outline" disabled={go.isPending} onClick={() => go.mutate({ to: "REVIEWED" })}>{t("toReviewed")}</Button>}
        {next.includes("APPROVED") && ec.can.approve && <Button size="sm" disabled={go.isPending} onClick={() => go.mutate({ to: "APPROVED" })}>{t("toApproved")}</Button>}
        {next.includes("PUBLISHED") && ec.can.publish && (
          <CriticalConfirmDialog
            tone="primary"
            trigger={<Button size="sm">{t("toPublished")}</Button>}
            title={t("publishTitle", { klass: ec.class.name })}
            impact={[t("publishImpact1", { count: ec.students }), t("publishImpact2"), t("publishImpact3", { scale: ec.grading.scale, version: ec.grading.version })]}
            confirmPhrase="PUBLISH"
            actionLabel={t("toPublished")}
            onConfirm={async () => {
              await go.mutateAsync({ to: "PUBLISHED" });
              toast.success(t("statuses.PUBLISHED"));
            }}
          />
        )}
      </div>
    </div>
  );
}

// ── Marks entry (FR-055/056) ──────────────────────────────────────────────────
type Cell = { raw: string };
const toRaw = (m: { value: number | null; isAbsent: boolean } | null) => (m ? (m.isAbsent ? "AB" : m.value == null ? "" : String(m.value)) : "");
function parseCell(raw: string, max: number): { ok: true; value: number | null; isAbsent: boolean } | { ok: false } {
  const v = raw.trim().toUpperCase();
  if (v === "") return { ok: true, value: null, isAbsent: false };
  if (v === "AB" || v === "A") return { ok: true, value: null, isAbsent: true };
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return { ok: false };
  const n = Number(v);
  return n >= 0 && n <= max ? { ok: true, value: n, isAbsent: false } : { ok: false };
}

function MarksTab({ ec }: { ec: ExamClassDetail }) {
  const t = useTranslations("exams");
  const tt = useTranslations("transcript");
  const lang = useLocale();
  const qc = useQueryClient();
  const url = useUrlState({ msec: "", msub: "" });
  // Pre-select what this person may enter; a pure teacher is offered nothing else.
  const { me } = useSession();
  const sectionId = url.get("msec") || ec.enterable[0]?.sectionId || ec.sections[0]?.id || "";
  const classTeacher = me?.teaching.assignments.some((a) => a.sectionId === sectionId && a.role === "CLASS_TEACHER");
  const subjects = me?.teaching.only && !classTeacher ? ec.subjects.filter((s) => me.teaching.assignments.some((a) => a.sectionId === sectionId && a.subjectId === s.subjectId)) : ec.subjects;
  const wanted = url.get("msub");
  const subjectId = (subjects.some((s) => s.subjectId === wanted) && wanted) || ec.enterable.find((x) => x.sectionId === sectionId && subjects.some((s) => s.subjectId === x.subjectId))?.subjectId || subjects[0]?.subjectId || "";
  const sheet = useQuery({
    queryKey: ["marks", ec.id, sectionId, subjectId],
    enabled: !!sectionId && !!subjectId,
    queryFn: () => api<MarksSheet>(`tenant/exam-classes/${ec.id}/marks${qs({ sectionId, subjectId })}`),
  });
  const [cells, setCells] = useState<Record<string, Cell>>({});
  const [original, setOriginal] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!sheet.data) return;
    const init: Record<string, Cell> = {};
    for (const s of sheet.data.students) for (const c of sheet.data.components) init[`${s.id}:${c.id}`] = { raw: toRaw(s.marks[c.id] ?? null) };
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset grid when the sheet changes
    setOriginal(Object.fromEntries(Object.entries(init).map(([k, v]) => [k, v.raw])));
    setCells(init);
  }, [sheet.data]);

  const inputs = useRef(new Map<string, HTMLInputElement>());
  const changed = Object.entries(cells).filter(([k, v]) => v.raw !== original[k]);
  const invalid = sheet.data ? Object.entries(cells).filter(([k, v]) => !parseCell(v.raw, sheet.data!.components.find((c) => c.id === k.split(":")[1])!.maxMarks).ok).length : 0;

  const save = useMutation({
    mutationFn: () =>
      api<{ saved: number }>(`tenant/exam-classes/${ec.id}/marks`, {
        method: "PUT",
        body: {
          sectionId,
          subjectId,
          entries: changed.map(([k, v]) => {
            const [studentId, componentId] = k.split(":") as [string, string];
            const p = parseCell(v.raw, sheet.data!.components.find((c) => c.id === componentId)!.maxMarks) as { value: number | null; isAbsent: boolean };
            return { studentId, componentId, value: p.value, isAbsent: p.isAbsent };
          }),
        },
      }),
    onSuccess: (r) => {
      toast.success(`${t("saveMarks")} · ${r.saved}`);
      void qc.invalidateQueries({ queryKey: ["marks", ec.id] });
      void qc.invalidateQueries({ queryKey: ["exam-class", ec.id] });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.details.length) toast.error(e.details.map((d) => d.message).slice(0, 3).join(" · "));
      else toastError(e);
    },
  });

  const subject = ec.subjects.find((s) => s.subjectId === subjectId);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-3">
        <Field id="m-section" label={tt("section")} className="w-52">
          <Select value={sectionId} onValueChange={(v) => url.set({ msec: v })}>
            <SelectTrigger id="m-section" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{ec.sections.map((s) => <SelectItem key={s.id} value={s.id}>{localName(lang, s)} · {s.campus.name}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        <Field id="m-subject" label={tt("subject")} className="min-w-64 flex-1">
          <Select value={subjectId} onValueChange={(v) => url.set({ msub: v })}>
            <SelectTrigger id="m-subject" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              {subjects.map((s) => (
                <SelectItem key={s.subjectId} value={s.subjectId}>
                  {localName(lang, s)} {s.isOptional && `(${tt("optional")})`} · {Math.round((s.entered / Math.max(1, s.expected)) * 100)}%
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {subject && <span className="pb-2 text-xs text-muted-foreground tabular-nums">{t("progress", { entered: subject.entered, expected: subject.expected })}</span>}
      </div>

      {sheet.isLoading ? <LoadingBlock rows={8} /> : sheet.error ? <ErrorBlock error={sheet.error} onRetry={() => sheet.refetch()} /> : sheet.data && (
        <div className="overflow-hidden rounded-xl border bg-card">
          <p className="flex flex-wrap items-center gap-2 border-b px-4 py-2 text-xs text-muted-foreground">
            {sheet.data.canEdit ? t("keyboard") : sheet.data.status !== "DRAFT" ? <><Lock className="size-3" /> {t("locked")}</> : t("notYours")}
          </p>
          {!sheet.data.students.length ? <EmptyBlock /> : (
            <div className="overflow-x-auto">
              <table className="w-full border-separate border-spacing-0 text-sm">
                <thead className="bg-surface-muted text-xs text-muted-foreground">
                  <tr>
                    <th className="sticky left-0 z-10 w-12 border-b bg-surface-muted px-3 py-2 text-right font-semibold">#</th>
                    <th className="sticky left-12 z-10 min-w-44 border-r border-b bg-surface-muted px-3 py-2 text-left font-semibold">{t("student")}</th>
                    {sheet.data.components.map((c) => (
                      <th key={c.id} className="w-32 border-b px-3 py-2 text-right font-semibold">
                        {c.code} <span className="font-normal">/ {c.maxMarks}</span>
                        {c.passMarks != null && <span className="block font-normal">pass {c.passMarks} · {c.weight}%</span>}
                      </th>
                    ))}
                    <th className="w-24 border-b px-3 py-2 text-right font-semibold">{t("total")}</th>
                  </tr>
                </thead>
                <tbody>
                  {sheet.data.students.map((s, ri) => {
                    const total = sheet.data!.components.reduce((n, c) => {
                      const p = parseCell(cells[`${s.id}:${c.id}`]?.raw ?? "", c.maxMarks);
                      return n + (p.ok && p.value ? p.value : 0);
                    }, 0);
                    return (
                      <tr key={s.id} className="group/row">
                        <td className="sticky left-0 border-b bg-card px-3 text-right font-mono text-muted-foreground num group-focus-within/row:bg-accent">{s.rollNo ?? "—"}</td>
                        <td className="sticky left-12 truncate border-r border-b bg-card px-3 font-medium group-focus-within/row:bg-accent">{lang === "bn" && s.fullNameBn ? s.fullNameBn : s.fullName}</td>
                        {sheet.data!.components.map((c, ci) => {
                          const k = `${s.id}:${c.id}`;
                          const raw = cells[k]?.raw ?? "";
                          const ok = parseCell(raw, c.maxMarks).ok;
                          return (
                            <td key={c.id} className="h-11 border-b px-2">
                              <input
                                ref={(el) => {
                                  if (el) inputs.current.set(`${ri}:${ci}`, el);
                                }}
                                inputMode="decimal"
                                enterKeyHint="next"
                                autoComplete="off"
                                disabled={!sheet.data!.canEdit}
                                aria-label={`${c.code} · ${s.fullName} (0–${c.maxMarks})`}
                                aria-invalid={!ok}
                                title={!ok ? t("outOfRange", { max: c.maxMarks }) : undefined}
                                value={raw}
                                onFocus={(e) => e.currentTarget.select()}
                                onChange={(e) => setCells((x) => ({ ...x, [k]: { raw: e.target.value.toUpperCase() } }))}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === "ArrowDown") {
                                    e.preventDefault();
                                    inputs.current.get(`${ri + 1}:${ci}`)?.focus();
                                  } else if (e.key === "ArrowUp") {
                                    e.preventDefault();
                                    inputs.current.get(`${ri - 1}:${ci}`)?.focus();
                                  }
                                }}
                                className={cn(
                                  "h-8 w-full rounded-md border border-input bg-transparent px-2 text-right font-medium tabular-nums outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:border-transparent disabled:opacity-80",
                                  !ok && "border-destructive bg-destructive-subtle text-destructive-subtle-foreground",
                                  raw === "AB" && "text-warning",
                                  raw !== original[k] && ok && "border-primary/60",
                                )}
                              />
                            </td>
                          );
                        })}
                        <td className="border-b px-3 font-semibold num">{total || ""}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {sheet.data.canEdit && (
            <div className="flex flex-wrap items-center gap-3 border-t px-4 py-3 text-sm">
              {invalid > 0 && <Badge variant="destructive">{invalid} ✗</Badge>}
              <span className="text-muted-foreground tabular-nums">{t("changedCount", { count: changed.length })}</span>
              <Button className="ml-auto" disabled={!changed.length || invalid > 0 || save.isPending} onClick={() => save.mutate()}>
                {save.isPending && <Loader2 className="animate-spin" />} {t("saveMarks")}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Results (FR-057) ──────────────────────────────────────────────────────────
function ResultsTab({ ec }: { ec: ExamClassDetail }) {
  const t = useTranslations("exams");
  const tt = useTranslations("transcript");
  const lang = useLocale();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["exam-results", ec.id], queryFn: () => api<{ status: string; results: ResultRow[] }>(`tenant/exam-classes/${ec.id}/results`) });
  const compute = useMutation({
    mutationFn: () => api<{ students: number; missingMarks: number }>(`tenant/exam-classes/${ec.id}/compute`, { method: "POST" }),
    onSuccess: (r) => {
      toast.success(t("computed", { students: r.students, missing: r.missingMarks }));
      void qc.invalidateQueries({ queryKey: ["exam-results", ec.id] });
      void qc.invalidateQueries({ queryKey: ["exam-class", ec.id] });
    },
    onError: toastError,
  });
  const stale = !!ec.marksChangedAt && (!ec.resultsComputedAt || ec.resultsComputedAt < ec.marksChangedAt);
  return (
    <Section
      title={t("results")}
      actions={
        ec.resultStatus === "DRAFT" && ec.can.compute && (
          <Button size="sm" variant={stale ? "default" : "outline"} disabled={compute.isPending} onClick={() => compute.mutate()}>
            {compute.isPending ? <Loader2 className="animate-spin" /> : <Calculator />} {t("compute")}
          </Button>
        )
      }
    >
      {q.isLoading ? <LoadingBlock /> : q.error ? <ErrorBlock error={q.error} onRetry={() => q.refetch()} /> : !q.data?.results.length ? <EmptyBlock>{t("noResults")}</EmptyBlock> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-muted text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-right font-semibold">{t("rank")}</th>
                <th className="px-3 py-2 text-left font-semibold">{t("student")}</th>
                <th className="px-3 py-2 text-left font-semibold">{tt("section")} · {tt("roll")}</th>
                <th className="px-3 py-2 text-right font-semibold">{t("total")}</th>
                <th className="px-3 py-2 text-right font-semibold">%</th>
                <th className="px-3 py-2 text-right font-semibold">{t("gpa")}</th>
                <th className="px-3 py-2 text-center font-semibold">{t("grade")}</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y">
              {q.data.results.map((r) => {
                const missing = r.subjects.reduce((n, s) => n + s.missing, 0);
                return (
                  <tr key={r.id} className="h-10">
                    <td className="px-3 num">{r.rank ?? "—"}</td>
                    <td className="px-3">
                      <span className="font-medium">{lang === "bn" && r.student.fullNameBn ? r.student.fullNameBn : r.student.fullName}</span>
                      <span className="ml-2 font-mono text-[11px] text-muted-foreground">{r.student.studentNo}</span>
                      {r.revision > 0 && <Badge variant="warning" className="ml-2">rev {r.revision}</Badge>}
                    </td>
                    <td className="px-3 text-xs text-muted-foreground">{r.enrollment.section.name} · {r.enrollment.rollNo ?? "—"}</td>
                    <td className="px-3 num">{r.totalObtained}/{r.totalFull}</td>
                    <td className="px-3 num">{r.percentage.toFixed(2)}</td>
                    <td className="px-3 num font-semibold">{missing ? "—" : r.gpa.toFixed(2)}</td>
                    <td className="px-3 text-center">
                      {missing ? <Badge variant="warning">{missing} ?</Badge> : <Badge variant={r.isPass ? (r.letter === "A+" ? "success" : "secondary") : "destructive"} className="font-mono">{r.letter}</Badge>}
                    </td>
                    <td className="px-3 text-right">
                      <Button size="xs" variant="ghost" asChild>
                        <Link href={`/students/${r.studentId}/transcript?exam=${ec.exam.id}`}><FileText /> {t("transcript")}</Link>
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

// ── Revisions (FR-059) ────────────────────────────────────────────────────────
interface Revision { id: string; revision: number; reason: string; revisedAt: string; before: { gpa: number; letter: string; marks: Record<string, unknown> }; after: { gpa: number; letter: string; marks: Record<string, unknown> }; student: { fullName: string; studentNo: string } }

function RevisionsTab({ ec }: { ec: ExamClassDetail }) {
  const t = useTranslations("exams");
  const q = useQuery({ queryKey: ["revisions", ec.id], queryFn: () => api<Revision[]>(`tenant/exam-classes/${ec.id}/revisions`) });
  return (
    <Section title={t("revisions")} actions={ec.can.publish && <RevisionDialog ec={ec} />}>
      {q.isLoading ? <LoadingBlock /> : !q.data?.length ? <EmptyBlock>{t("noRevisions")}</EmptyBlock> : (
        <ul className="divide-y text-sm">
          {q.data.map((r) => {
            const changes = Object.keys(r.after.marks).filter((k) => r.after.marks[k] !== r.before.marks[k]);
            return (
              <li key={r.id} className="space-y-1 px-4 py-3">
                <p className="flex flex-wrap items-center gap-2">
                  <Badge variant="warning">rev {r.revision}</Badge>
                  <span className="font-medium">{r.student.fullName}</span>
                  <span className="font-mono text-xs text-muted-foreground">{r.student.studentNo}</span>
                  <span className="ml-auto text-xs text-muted-foreground">{new Date(r.revisedAt).toLocaleString()}</span>
                </p>
                <p className="text-muted-foreground">{r.reason}</p>
                <p className="text-xs tabular-nums">
                  {changes.map((k) => `${k}: ${r.before.marks[k] ?? "—"} → ${r.after.marks[k] ?? "—"}`).join(" · ")} · {t("gpa")} {r.before.gpa.toFixed(2)} ({r.before.letter}) → {r.after.gpa.toFixed(2)} ({r.after.letter})
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

function RevisionDialog({ ec }: { ec: ExamClassDetail }) {
  const t = useTranslations("exams");
  const tc = useTranslations("common");
  const lang = useLocale();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const results = useQuery({ queryKey: ["exam-results", ec.id], queryFn: () => api<{ results: ResultRow[] }>(`tenant/exam-classes/${ec.id}/results`) });
  const [studentId, setStudentId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const row = results.data?.results.find((r) => r.studentId === studentId);
  const sectionId = ec.sections.find((s) => s.name === row?.enrollment.section.name)?.id ?? "";
  const subject = ec.subjects.find((s) => s.subjectId === subjectId);
  const sheet = useQuery({
    queryKey: ["marks", ec.id, sectionId, subjectId],
    enabled: open && !!sectionId && !!subjectId,
    queryFn: () => api<MarksSheet>(`tenant/exam-classes/${ec.id}/marks${qs({ sectionId, subjectId })}`),
  });
  const current = useMemo(() => sheet.data?.students.find((s) => s.id === studentId)?.marks ?? {}, [sheet.data, studentId]);
  const parsed = subject?.components.map((c) => ({ c, raw: values[c.id] ?? toRaw(current[c.id] ?? null) })) ?? [];
  const valid = parsed.every((p) => parseCell(p.raw, p.c.maxMarks).ok) && reason.trim().length >= 10;
  const submit = useMutation({
    mutationFn: () =>
      api(`tenant/exam-classes/${ec.id}/revisions`, {
        method: "POST",
        body: {
          studentId,
          reason,
          marks: parsed.map((p) => {
            const v = parseCell(p.raw, p.c.maxMarks) as { value: number | null; isAbsent: boolean };
            return { componentId: p.c.id, value: v.value, isAbsent: v.isAbsent };
          }),
        },
      }),
    onSuccess: () => {
      setOpen(false);
      setValues({});
      setReason("");
      for (const k of [["revisions", ec.id], ["exam-results", ec.id], ["marks", ec.id]]) void qc.invalidateQueries({ queryKey: k });
      toast.success(t("revisions"));
    },
    onError: toastError,
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="outline">{t("newRevision")}</Button></DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>{t("newRevision")}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Select value={studentId} onValueChange={(v) => { setStudentId(v); setValues({}); }}>
              <SelectTrigger aria-label={t("student")} className="w-full"><SelectValue placeholder={t("student")} /></SelectTrigger>
              <SelectContent>{results.data?.results.map((r) => <SelectItem key={r.studentId} value={r.studentId}>{r.student.fullName}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={subjectId} onValueChange={(v) => { setSubjectId(v); setValues({}); }}>
              <SelectTrigger aria-label={t("subjectLabel")} className="w-full"><SelectValue placeholder="—" /></SelectTrigger>
              <SelectContent>{ec.subjects.map((s) => <SelectItem key={s.subjectId} value={s.subjectId}>{localName(lang, s)}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {parsed.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-3">
              {parsed.map(({ c, raw }) => (
                <Field key={c.id} id={`r-${c.id}`} label={`${c.code} / ${c.maxMarks}`}>
                  <Input id={`r-${c.id}`} inputMode="decimal" className="text-right tabular-nums" aria-invalid={!parseCell(raw, c.maxMarks).ok} value={raw} onChange={(e) => setValues((v) => ({ ...v, [c.id]: e.target.value.toUpperCase() }))} />
                </Field>
              ))}
            </div>
          )}
          <Field id="r-reason" label={t("revisionReason")} required>
            <Textarea id="r-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>{tc("cancel")}</Button>
          <Button disabled={!valid || !studentId || !subjectId || submit.isPending} onClick={() => submit.mutate()}>{submit.isPending && <Loader2 className="animate-spin" />}{tc("save")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
