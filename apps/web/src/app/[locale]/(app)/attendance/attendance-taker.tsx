"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCheck, History, Loader2, Lock } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { ATTENDANCE_STATUS, attendancePercent, type AttendanceStatus } from "@shikkhadesk/shared";
import { EmptyBlock, ErrorBlock, Field, LoadingBlock, PageBody, PageHeader, toastError } from "@/components/app/page";
import { ReasonDialog } from "@/components/patterns/confirm-dialogs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, qs } from "@/lib/client/api";
import { localName, useClasses } from "@/lib/client/refs";
import { useToday } from "@/lib/client/today";
import { useUrlState } from "@/lib/client/url-state";
import { cn } from "@/lib/utils";

interface MySection { id: string; name: string; nameBn: string | null; class: { id: string; name: string; nameBn: string | null }; campus: { name: string }; students: number; canRecord: boolean; classTeacher: boolean; subjectIds: string[] }
interface Sheet {
  date: string;
  isFuture: boolean;
  session: { id: string; status: "DRAFT" | "SUBMITTED"; submittedAt: string | null } | null;
  canRecord: boolean;
  canCorrect: boolean;
  students: { id: string; studentNo: string; fullName: string; fullNameBn: string | null; rollNo: number | null; record: { id: string; status: AttendanceStatus; corrections: { from: string; to: string; reason: string }[] } | null }[];
}

/** Phase 1 status language: letter + colour + label, never colour alone (WCAG 1.4.1). */
const STYLE: Record<AttendanceStatus, string> = {
  PRESENT: "bg-success-subtle text-success-subtle-foreground ring-success/40",
  ABSENT: "bg-destructive-subtle text-destructive-subtle-foreground ring-destructive/50",
  LATE: "bg-warning-subtle text-warning-subtle-foreground ring-warning/50",
  EXCUSED: "bg-info-subtle text-info-subtle-foreground ring-info/40",
};
const KEY: Record<string, AttendanceStatus> = { p: "PRESENT", a: "ABSENT", l: "LATE", e: "EXCUSED" };
const DAILY = "__daily";

/** FR-047 – FR-050: fast, thumb- and keyboard-friendly roll call. */
export function AttendanceTaker() {
  const t = useTranslations("attendance");
  const ts = useTranslations("attendance.statuses");
  const lang = useLocale();
  const qc = useQueryClient();
  const today = useToday();
  const url = useUrlState({ section: "", date: "", subject: "" });
  const sections = useQuery({ queryKey: ["att-my-sections"], queryFn: () => api<MySection[]>("tenant/attendance/my-sections") });
  const classes = useClasses();

  const sectionId = url.get("section") || sections.data?.find((s) => s.canRecord && s.students > 0)?.id || sections.data?.find((s) => s.students > 0)?.id || sections.data?.[0]?.id || "";
  const date = url.get("date") || today;
  const subjectId = url.get("subject") || null;
  const section = sections.data?.find((s) => s.id === sectionId);
  const subjects = classes.data?.find((c) => c.id === section?.class.id)?.subjects ?? [];
  const key = { sectionId, date, subjectId };

  const sheet = useQuery({
    queryKey: ["att-sheet", key],
    enabled: !!sectionId && !!date,
    queryFn: () => api<Sheet>(`tenant/attendance/sheet${qs(key)}`),
  });

  // Local working copy; defaults to PRESENT for a new roll call.
  const [draft, setDraft] = useState<Record<string, AttendanceStatus>>({});
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!sheet.data) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset working copy when the sheet changes
    setDraft(Object.fromEntries(sheet.data.students.map((s) => [s.id, s.record?.status ?? "PRESENT"])));
    setDirty(false);
  }, [sheet.data]);

  const submitted = sheet.data?.session?.status === "SUBMITTED";
  const editable = !!sheet.data?.canRecord && !submitted && !sheet.data.isFuture;
  const counts = useMemo(() => {
    const c = { present: 0, absent: 0, late: 0, excused: 0 };
    for (const s of Object.values(draft)) c[s.toLowerCase() as keyof typeof c]++;
    return c;
  }, [draft]);

  const setStatus = (studentId: string, status: AttendanceStatus) => {
    if (!editable) return;
    setDraft((d) => ({ ...d, [studentId]: status }));
    setDirty(true);
  };
  const allPresent = () => {
    if (!editable || !sheet.data) return;
    setDraft(Object.fromEntries(sheet.data.students.map((s) => [s.id, "PRESENT" as const])));
    setDirty(true);
  };

  const save = useMutation({
    mutationFn: (submit: boolean) =>
      api<{ status: string }>("tenant/attendance/sessions", {
        method: "PUT",
        body: { ...key, submit, records: sheet.data!.students.map((s) => ({ studentId: s.id, status: draft[s.id] ?? "PRESENT" })) },
      }),
    onSuccess: (r) => {
      toast.success(r.status === "SUBMITTED" ? t("submitted") : t("draft"));
      void qc.invalidateQueries({ queryKey: ["att-sheet"] });
    },
    onError: toastError,
  });

  // Keyboard: P/A/L/E on the focused row, arrows to move, Shift+P = everyone present.
  const rows = useRef<(HTMLLIElement | null)[]>([]);
  const onKey = (e: React.KeyboardEvent, i: number, studentId: string) => {
    if (e.shiftKey && e.key.toLowerCase() === "p") return (e.preventDefault(), allPresent());
    const status = KEY[e.key.toLowerCase()];
    if (status) {
      e.preventDefault();
      if (submitted) return;
      setStatus(studentId, status);
      rows.current[i + 1]?.focus();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      rows.current[i + 1]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      rows.current[i - 1]?.focus();
    }
  };

  const [correcting, setCorrecting] = useState<{ recordId: string; name: string; from: AttendanceStatus; to: AttendanceStatus } | null>(null);
  const correct = useMutation({
    mutationFn: ({ recordId, to, reason }: { recordId: string; to: AttendanceStatus; reason: string }) => api(`tenant/attendance/records/${recordId}/corrections`, { method: "POST", body: { status: to, reason } }),
    onSuccess: () => {
      toast.success(t("corrected"));
      void qc.invalidateQueries({ queryKey: ["att-sheet"] });
    },
    onError: toastError,
  });

  const mine = sections.data?.filter((s) => s.canRecord) ?? [];
  const others = sections.data?.filter((s) => !s.canRecord) ?? [];
  const label = (s: MySection) => `${localName(lang, s.class)} · ${localName(lang, s)} · ${s.campus.name} (${s.students})`;
  const pct = attendancePercent(counts);

  return (
    <>
      <PageHeader title={t("title")} description={t("shortcuts")} />
      <PageBody>
        <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-3">
          <Field id="a-section" label={t("section")} className="min-w-64 flex-1">
            <Select value={sectionId} onValueChange={(v) => url.set({ section: v, subject: null })}>
              <SelectTrigger id="a-section" className="h-10! w-full"><SelectValue placeholder="—" /></SelectTrigger>
              <SelectContent>
                {mine.length > 0 && (
                  <SelectGroup>
                    <SelectLabel>{t("myClasses")}</SelectLabel>
                    {mine.map((s) => <SelectItem key={s.id} value={s.id}>{label(s)}</SelectItem>)}
                  </SelectGroup>
                )}
                {others.length > 0 && (
                  <SelectGroup>
                    <SelectLabel>{t("otherClasses")}</SelectLabel>
                    {others.map((s) => <SelectItem key={s.id} value={s.id}>{label(s)}</SelectItem>)}
                  </SelectGroup>
                )}
              </SelectContent>
            </Select>
          </Field>
          <Field id="a-date" label={t("date")} className="w-40">
            <Input id="a-date" type="date" className="h-10" value={date} max={today || undefined} onChange={(e) => url.set({ date: e.target.value })} />
          </Field>
          <Field id="a-subject" label={t("subject")} className="w-52">
            <Select value={subjectId ?? DAILY} onValueChange={(v) => url.set({ subject: v === DAILY ? null : v })}>
              <SelectTrigger id="a-subject" className="h-10! w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={DAILY}>{t("daily")}</SelectItem>
                {subjects.map((s) => <SelectItem key={s.subject.id} value={s.subject.id}>{localName(lang, s.subject)}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
        </div>

        {sections.isLoading || sheet.isLoading ? (
          <LoadingBlock rows={8} />
        ) : sheet.error ? (
          <ErrorBlock error={sheet.error} onRetry={() => sheet.refetch()} />
        ) : !sheet.data ? null : !sheet.data.students.length ? (
          <EmptyBlock>{t("noStudents")}</EmptyBlock>
        ) : (
          <div className="overflow-hidden rounded-xl border bg-card">
            <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2.5 text-sm">
              {submitted ? (
                <Badge variant="success"><Lock /> {t("submitted")}</Badge>
              ) : sheet.data.session ? (
                <Badge variant="warning">{t("draft")}</Badge>
              ) : (
                <Badge variant="muted">{t("notTaken")}</Badge>
              )}
              {dirty && <span className="text-xs text-warning">{t("unsaved")}</span>}
              {!sheet.data.canRecord && <span className="text-xs text-muted-foreground">{t("readOnly")}</span>}
              {sheet.data.isFuture && <span className="text-xs text-destructive">{t("future")}</span>}
              {editable && (
                <Button size="sm" variant="outline" className="ml-auto" onClick={allPresent}>
                  <CheckCheck /> {t("markAllPresent")}
                </Button>
              )}
            </div>

            <ul aria-label={t("section")} className="divide-y">
              {sheet.data.students.map((s, i) => {
                const status = draft[s.id] ?? "PRESENT";
                const corrected = (s.record?.corrections.length ?? 0) > 0;
                return (
                  <li
                    key={s.id}
                    ref={(el) => {
                      rows.current[i] = el;
                    }}
                    tabIndex={0}
                    onKeyDown={(e) => onKey(e, i, s.id)}
                    className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 outline-none focus-visible:bg-accent"
                  >
                    <span className="w-8 font-mono text-sm text-muted-foreground num">{s.rollNo ?? "—"}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{lang === "bn" && s.fullNameBn ? s.fullNameBn : s.fullName}</span>
                      <span className="block font-mono text-[11px] text-muted-foreground">{s.studentNo}</span>
                    </span>
                    {corrected && (
                      <span title={s.record!.corrections.map((c) => `${c.from} → ${c.to}: ${c.reason}`).join("\n")} className="flex items-center gap-1 text-xs text-muted-foreground">
                        <History className="size-3.5" /> <span className="hidden sm:inline">{t("corrected")}</span>
                      </span>
                    )}
                    {/* Below sm the buttons take their own full-width line so the name stays readable. */}
                    <div role="radiogroup" aria-label={s.fullName} className="flex w-full justify-between gap-1 pl-11 sm:w-auto sm:justify-start sm:pl-0">
                      {ATTENDANCE_STATUS.map((st) => {
                        const on = status === st;
                        return (
                          <button
                            key={st}
                            type="button"
                            role="radio"
                            aria-checked={on}
                            aria-label={ts(st)}
                            tabIndex={-1}
                            disabled={!editable && !(submitted && sheet.data!.canCorrect && s.record && !on)}
                            onClick={() => {
                              if (editable) setStatus(s.id, st);
                              else if (submitted && s.record && !on) setCorrecting({ recordId: s.record.id, name: s.fullName, from: status, to: st });
                            }}
                            className={cn(
                              "flex h-10 min-w-10 items-center justify-center gap-1 rounded-full px-2.5 text-sm font-semibold transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default",
                              on ? `${STYLE[st]} ring-1` : "text-muted-foreground hover:bg-accent disabled:hover:bg-transparent",
                            )}
                          >
                            <span className="font-mono">{st[0]}</span>
                            {on && <span className="hidden text-xs font-medium sm:inline">{ts(st)}</span>}
                          </button>
                        );
                      })}
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="sticky bottom-0 space-y-2 border-t bg-card/95 px-4 py-3 backdrop-blur">
              <div className="grid grid-cols-5 gap-1.5 text-center text-xs" aria-live="polite">
                {ATTENDANCE_STATUS.map((st) => (
                  <div key={st} className={cn("rounded-md py-1 ring-1", STYLE[st])}>
                    <div className="text-base font-bold tabular-nums">{counts[st.toLowerCase() as keyof typeof counts]}</div>
                    {ts(st)}
                  </div>
                ))}
                <div className="rounded-md bg-muted py-1 ring-1 ring-border">
                  <div className="text-base font-bold tabular-nums">{pct == null ? "—" : `${pct}%`}</div>%
                </div>
              </div>
              {editable && (
                <div className="flex gap-2">
                  <Button variant="outline" className="h-11 flex-1" disabled={save.isPending} onClick={() => save.mutate(false)}>{t("saveDraft")}</Button>
                  <Button size="touch" className="flex-[2]" disabled={save.isPending} onClick={() => save.mutate(true)}>
                    {save.isPending && <Loader2 className="animate-spin" />}
                    {t("submit")} ({sheet.data.students.length})
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}

        <ReasonDialog
          open={!!correcting}
          onOpenChange={(o) => !o && setCorrecting(null)}
          title={t("correctTitle")}
          description={correcting ? t("correctHint", { name: correcting.name, from: ts(correcting.from), to: ts(correcting.to) }) : ""}
          actionLabel={t("corrected")}
          onConfirm={(reason) => {
            if (correcting) correct.mutate({ recordId: correcting.recordId, to: correcting.to, reason });
            setCorrecting(null);
          }}
        />
      </PageBody>
    </>
  );
}
