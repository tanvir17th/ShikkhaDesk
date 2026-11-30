"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Loader2, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { TimetableConflict } from "@shikkhadesk/shared";
import { ErrorBlock, Field, LoadingBlock, PageBody, PageHeader, toastError } from "@/components/app/page";
import { RoutineGrid, type RoutineEntry, type RoutinePeriod } from "@/components/app/routine-grid";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, ApiError, qs } from "@/lib/client/api";
import { localName, useClasses, useYears } from "@/lib/client/refs";
import { useCan, useSession } from "@/lib/client/session";
import { useUrlState } from "@/lib/client/url-state";

interface Routine {
  section: { id: string; name: string; class: { name: string; nameBn: string | null }; campus: { name: string } };
  periods: RoutinePeriod[];
  subjects: { id: string; code: string; name: string; nameBn: string | null }[];
  teachers: { id: string; employee: { fullName: string; fullNameBn: string | null } }[];
  rooms: { id: string; code: string; name: string }[];
  entries: (RoutineEntry & { subject: RoutineEntry["subject"] & { id: string } })[];
  canManage: boolean;
}

/** FR-044 – FR-046: class routine builder with live conflict detection; teachers see their own week. */
export function Timetable() {
  const t = useTranslations("timetable");
  const lang = useLocale();
  const can = useCan();
  const years = useYears();
  const classes = useClasses();
  const url = useUrlState({ section: "", view: "" });
  const yearId = years.data?.find((y) => y.isCurrent)?.id ?? "";
  const { me } = useSession();
  const mine = me?.teaching.only ? new Set(me.teaching.assignments.map((a) => a.sectionId)) : null;
  const sections = classes.data?.flatMap((c) => c.sections.filter((s) => s.isActive && (!mine || mine.has(s.id))).map((s) => ({ id: s.id, label: `${localName(lang, c)} · ${s.name}${s.campus ? ` (${s.campus.name})` : ""}` }))) ?? [];
  const view = url.get("view") || (can("timetable.manage") ? "section" : "mine");
  const sectionId = url.get("section");

  return (
    <>
      <PageHeader
        title={t("title")}
        actions={
          <Tabs value={view} onValueChange={(v) => url.set({ view: v })}>
            <TabsList>
              <TabsTrigger value="mine">{t("mine")}</TabsTrigger>
              <TabsTrigger value="section">{t("section")}</TabsTrigger>
            </TabsList>
          </Tabs>
        }
      />
      <PageBody>
        {view === "mine" ? (
          <MyRoutine />
        ) : (
          <>
            <Select value={sectionId} onValueChange={(v) => url.set({ section: v })}>
              <SelectTrigger className="w-80" aria-label={t("section")}><SelectValue placeholder={t("pickSection")} /></SelectTrigger>
              <SelectContent>{sections.map((s) => <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>)}</SelectContent>
            </Select>
            {sectionId && yearId ? <SectionBuilder sectionId={sectionId} yearId={yearId} /> : <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">{t("pickSection")}</p>}
          </>
        )}
      </PageBody>
    </>
  );
}

function MyRoutine() {
  const t = useTranslations("timetable");
  const q = useQuery({ queryKey: ["timetable-mine"], queryFn: () => api<{ entries: RoutineEntry[]; periods: RoutinePeriod[] }>("tenant/timetable/mine") });
  if (q.isLoading) return <LoadingBlock />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} />;
  if (!q.data.entries.length) return <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">{t("noRoutine")}</p>;
  return <RoutineGrid periods={q.data.periods} entries={q.data.entries} showSection />;
}

function SectionBuilder({ sectionId, yearId }: { sectionId: string; yearId: string }) {
  const t = useTranslations("timetable");
  const q = useQuery({ queryKey: ["timetable", sectionId, yearId], queryFn: () => api<Routine>(`tenant/timetable/sections/${sectionId}${qs({ academicYearId: yearId })}`) });
  const [cell, setCell] = useState<{ day: number; period: number; entry?: Routine["entries"][number] } | null>(null);
  if (q.isLoading) return <LoadingBlock rows={8} />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data.periods.length) return <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">{t("noPeriods")}</p>;
  return (
    <>
      <RoutineGrid
        periods={q.data.periods}
        entries={q.data.entries}
        onCell={q.data.canManage ? (day, period, entry) => setCell({ day, period, entry: entry as Routine["entries"][number] | undefined }) : undefined}
      />
      {cell && <CellDialog routine={q.data} yearId={yearId} cell={cell} onClose={() => setCell(null)} />}
    </>
  );
}

function CellDialog({ routine, yearId, cell, onClose }: { routine: Routine; yearId: string; cell: { day: number; period: number; entry?: Routine["entries"][number] }; onClose: () => void }) {
  const t = useTranslations("timetable");
  const tc = useTranslations("common");
  const lang = useLocale();
  const qc = useQueryClient();
  const [v, setV] = useState({
    subjectId: cell.entry?.subject.id ?? routine.subjects[0]?.id ?? "",
    teacherId: cell.entry?.teacher?.id ?? "",
    roomId: cell.entry?.room?.id ?? "",
  });
  const [conflicts, setConflicts] = useState<TimetableConflict[] | null>(null);
  const [pending, setPending] = useState(false);
  const body = { academicYearId: yearId, sectionId: routine.section.id, dayOfWeek: cell.day, period: cell.period, subjectId: v.subjectId, teacherId: v.teacherId || null, roomId: v.roomId || null };

  // Live check as choices change (FR-045) — the server re-checks on save, and the DB enforces it.
  useEffect(() => {
    if (!v.subjectId) return;
    let alive = true;
    const timer = setTimeout(() => {
      setConflicts(null);
      api<{ conflicts: TimetableConflict[] }>("tenant/timetable/check", { method: "POST", body })
        .then((r) => alive && setConflicts(r.conflicts))
        .catch(() => alive && setConflicts([]));
    }, 150);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- body is derived from v + cell
  }, [v.subjectId, v.teacherId, v.roomId]);

  const done = () => {
    void qc.invalidateQueries({ queryKey: ["timetable", routine.section.id] });
    onClose();
  };
  const save = async () => {
    setPending(true);
    try {
      await api("tenant/timetable/entries", { method: "PUT", body });
      done();
    } catch (e) {
      if (e instanceof ApiError && e.code === "CONFLICT" && e.details.length) {
        setConflicts(e.details.map((d) => ({ kind: d.path as TimetableConflict["kind"], entryId: "", sectionLabel: d.message, subjectCode: "" })));
      } else toastError(e);
    } finally {
      setPending(false);
    }
  };
  const clear = async () => {
    if (!cell.entry) return;
    setPending(true);
    try {
      await api(`tenant/timetable/entries/${cell.entry.id}`, { method: "DELETE" });
      done();
    } catch (e) {
      toastError(e);
    } finally {
      setPending(false);
    }
  };
  const name = (x: { fullName: string; fullNameBn: string | null }) => (lang === "bn" && x.fullNameBn ? x.fullNameBn : x.fullName);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("editCell", { day: t(`days.${cell.day}` as "days.0"), period: cell.period })}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <Field id="c-subject" label={t("subject")}>
            <Select value={v.subjectId} onValueChange={(x) => setV({ ...v, subjectId: x })}>
              <SelectTrigger id="c-subject" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{routine.subjects.map((s) => <SelectItem key={s.id} value={s.id}>{s.code} · {localName(lang, s)}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field id="c-teacher" label={t("teacher")}>
            <Select value={v.teacherId || "none"} onValueChange={(x) => setV({ ...v, teacherId: x === "none" ? "" : x })}>
              <SelectTrigger id="c-teacher" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{t("noTeacher")}</SelectItem>
                {routine.teachers.map((x) => <SelectItem key={x.id} value={x.id}>{name(x.employee)}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          <Field id="c-room" label={t("room")}>
            <Select value={v.roomId || "none"} onValueChange={(x) => setV({ ...v, roomId: x === "none" ? "" : x })}>
              <SelectTrigger id="c-room" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{t("noRoom")}</SelectItem>
                {routine.rooms.map((r) => <SelectItem key={r.id} value={r.id}>{r.code} · {r.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          <div role="status" aria-live="polite" className="min-h-10 text-sm">
            {conflicts === null ? (
              <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="size-4 animate-spin" /> {t("checking")}</p>
            ) : conflicts.length ? (
              <ul className="space-y-1 rounded-lg border border-destructive/40 bg-destructive/5 p-2 text-destructive">
                {conflicts.map((c, i) => (
                  <li key={i} className="flex items-start gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0" /> {t(`conflictKinds.${c.kind}` as "conflictKinds.ROOM_BUSY", { what: c.subjectCode ? `${c.sectionLabel} · ${c.subjectCode}` : c.sectionLabel })}</li>
                ))}
              </ul>
            ) : (
              <p className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="size-4" /> {t("noConflicts")}</p>
            )}
          </div>
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          {cell.entry ? <Button variant="ghost" className="text-destructive" disabled={pending} onClick={() => void clear()}><Trash2 /> {t("clear")}</Button> : <span />}
          <span className="flex gap-2">
            <Button variant="outline" onClick={onClose}>{tc("cancel")}</Button>
            <Button disabled={pending || !v.subjectId || !!conflicts?.length} onClick={() => void save()}>{pending ? tc("saving") : tc("save")}</Button>
          </span>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
