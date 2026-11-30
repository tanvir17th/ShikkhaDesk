"use client";

import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { EmptyBlock, ErrorBlock, Field, LoadingBlock, PageBody, PageHeader, Section } from "@/components/app/page";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Link } from "@/i18n/navigation";
import { api, qs } from "@/lib/client/api";
import { localName } from "@/lib/client/refs";
import { useToday } from "@/lib/client/today";
import { useUrlState } from "@/lib/client/url-state";
import { cn } from "@/lib/utils";

interface Summary {
  sessions: number;
  overallPercent: number | null;
  students: { id: string; studentNo: string; fullName: string; fullNameBn: string | null; rollNo: number | null; present: number; absent: number; late: number; excused: number; percent: number | null }[];
  days: { date: string; present: number; absent: number; late: number; excused: number; percent: number | null }[];
}
interface MySection { id: string; name: string; nameBn: string | null; class: { name: string; nameBn: string | null }; campus: { name: string }; students: number }

const LOW = 75;

/** FR-051: totals match the underlying records (verified by the API integration tests). */
export function AttendanceSummary() {
  const t = useTranslations("attendance");
  const ts = useTranslations("attendance.statuses");
  const tc = useTranslations("common");
  const lang = useLocale();
  const today = useToday();
  const url = useUrlState({ section: "", from: "", to: "" });
  const sections = useQuery({ queryKey: ["att-my-sections"], queryFn: () => api<MySection[]>("tenant/attendance/my-sections") });
  const sectionId = url.get("section") || sections.data?.find((s) => s.students > 0)?.id || sections.data?.[0]?.id || "";
  const to = url.get("to") || today;
  const from = url.get("from") || (today ? `${today.slice(0, 8)}01` : "");
  const q = useQuery({
    queryKey: ["att-summary", sectionId, from, to],
    enabled: !!sectionId && !!from && !!to,
    queryFn: () => api<Summary>(`tenant/attendance/summary${qs({ sectionId, from, to })}`),
  });

  return (
    <>
      <PageHeader title={t("summaryTitle")} description={t("policy")} />
      <PageBody>
        <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-3">
          <Field id="s-section" label={t("section")} className="min-w-64 flex-1">
            <Select value={sectionId} onValueChange={(v) => url.set({ section: v })}>
              <SelectTrigger id="s-section" className="h-10! w-full"><SelectValue placeholder="—" /></SelectTrigger>
              <SelectContent>
                {sections.data?.map((s) => (
                  <SelectItem key={s.id} value={s.id}>{localName(lang, s.class)} · {localName(lang, s)} · {s.campus.name} ({s.students})</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field id="s-from" label={t("from")} className="w-40">
            <Input id="s-from" type="date" className="h-10" value={from} max={to} onChange={(e) => url.set({ from: e.target.value })} />
          </Field>
          <Field id="s-to" label={t("to")} className="w-40">
            <Input id="s-to" type="date" className="h-10" value={to} min={from} onChange={(e) => url.set({ to: e.target.value })} />
          </Field>
        </div>

        {q.isLoading ? <LoadingBlock rows={8} /> : q.error ? <ErrorBlock error={q.error} onRetry={() => q.refetch()} /> : q.data && !q.data.sessions ? <EmptyBlock>{t("noSessions")}</EmptyBlock> : q.data && (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <Stat label={t("overall")} value={q.data.overallPercent == null ? "—" : `${q.data.overallPercent}%`} />
              <Stat label={t("sessions")} value={String(q.data.sessions)} />
              <Stat label={t("low")} value={String(q.data.students.filter((s) => s.percent != null && s.percent < LOW).length)} tone={q.data.students.some((s) => s.percent != null && s.percent < LOW) ? "text-destructive" : undefined} />
            </div>
            <div className="grid gap-4 xl:grid-cols-[1fr_22rem]">
              <Section title={t("percent")}>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-surface-muted text-xs text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 text-right font-semibold">#</th>
                        <th className="px-3 py-2 text-left font-semibold">{tc("name")}</th>
                        {(["PRESENT", "ABSENT", "LATE", "EXCUSED"] as const).map((st) => <th key={st} className="px-3 py-2 text-right font-semibold">{ts(st)}</th>)}
                        <th className="px-3 py-2 text-right font-semibold">%</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {q.data.students.map((s) => {
                        const low = s.percent != null && s.percent < LOW;
                        return (
                          <tr key={s.id} className="h-10">
                            <td className="px-3 num">{s.rollNo ?? "—"}</td>
                            <td className="px-3">
                              <Link href={`/students/${s.id}`} className="font-medium hover:underline">{lang === "bn" && s.fullNameBn ? s.fullNameBn : s.fullName}</Link>
                            </td>
                            <td className="px-3 num">{s.present}</td>
                            <td className={cn("px-3 num", s.absent > 0 && "text-destructive")}>{s.absent}</td>
                            <td className="px-3 num">{s.late}</td>
                            <td className="px-3 num">{s.excused}</td>
                            <td className="px-3 text-right">
                              {s.percent == null ? "—" : <Badge variant={low ? "destructive" : s.percent >= 90 ? "success" : "secondary"} className="tabular-nums">{s.percent}%</Badge>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Section>
              <Section title={t("byDay")}>
                <ul className="max-h-[32rem] divide-y overflow-y-auto text-sm">
                  {q.data.days.map((d) => (
                    <li key={d.date} className="flex items-center gap-3 px-4 py-2">
                      <span className="w-24 font-mono text-xs text-muted-foreground">{d.date}</span>
                      <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                        <span className={cn("block h-full rounded-full", (d.percent ?? 0) < LOW ? "bg-destructive" : "bg-success")} style={{ width: `${d.percent ?? 0}%` }} />
                      </span>
                      <span className="w-14 text-right tabular-nums">{d.percent == null ? "—" : `${d.percent}%`}</span>
                    </li>
                  ))}
                </ul>
              </Section>
            </div>
          </>
        )}
      </PageBody>
    </>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("text-2xl font-semibold tabular-nums", tone)}>{value}</p>
    </div>
  );
}
