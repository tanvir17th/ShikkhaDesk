"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { ErrorBlock, LoadingBlock } from "@/components/app/page";
import { RoutineGrid, type RoutineEntry, type RoutinePeriod } from "@/components/app/routine-grid";
import { api } from "@/lib/client/api";
import { PortalPage, type PortalChild } from "@/lib/client/portal";
import { useToday } from "@/lib/client/today";
import { cn } from "@/lib/utils";

const DAYS = [0, 1, 2, 3, 4, 5, 6];

/** FR-075: weekly routine — a day picker on phones, the full grid on wider screens. */
export function PortalTimetable() {
  const t = useTranslations("nav");
  return <PortalPage title={t("portalTimetable")}>{(child) => <Routine child={child} />}</PortalPage>;
}

function Routine({ child }: { child: PortalChild }) {
  const t = useTranslations("timetable");
  const lang = useLocale();
  const today = useToday();
  const q = useQuery({ queryKey: ["portal-timetable", child.id], queryFn: () => api<{ periods: RoutinePeriod[]; entries: RoutineEntry[] }>(`tenant/portal/students/${child.id}/timetable`) });
  const todayDow = today ? new Date(`${today}T00:00:00Z`).getUTCDay() : 0;
  const [day, setDay] = useState<number | null>(null);
  if (q.isLoading) return <LoadingBlock rows={6} />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const days = DAYS.filter((d) => q.data.entries.some((e) => e.dayOfWeek === d));
  if (!days.length) return <p className="rounded-2xl border bg-card p-6 text-center text-sm text-muted-foreground">{t("noRoutine")}</p>;
  const selected = day ?? (days.includes(todayDow) ? todayDow : days[0]!);
  const bn = lang === "bn";

  return (
    <>
      <div className="md:hidden">
        <div role="tablist" className="mb-3 flex gap-1.5 overflow-x-auto">
          {days.map((d) => (
            <button key={d} role="tab" aria-selected={d === selected} onClick={() => setDay(d)}
              className={cn("rounded-full border px-3 py-1.5 text-sm", d === selected ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>
              {t(`daysShort.${d}` as "daysShort.0")}
            </button>
          ))}
        </div>
        <ol className="divide-y rounded-2xl border bg-card">
          {q.data.periods.map((p) => {
            const e = q.data.entries.find((x) => x.dayOfWeek === selected && x.period === p.number);
            return (
              <li key={p.number} className={cn("flex items-center gap-3 px-4 py-2.5 text-sm", p.isBreak && "bg-muted/50 text-muted-foreground")}>
                <span className="num w-24 shrink-0 text-xs text-muted-foreground">{p.startTime}–{p.endTime}</span>
                {p.isBreak ? (
                  <span className="italic">{p.label ?? t("break")}</span>
                ) : e ? (
                  <span className="flex-1">
                    <span className="font-medium">{bn && e.subject.nameBn ? e.subject.nameBn : e.subject.name}</span>
                    <span className="block text-xs text-muted-foreground">{[e.teacher?.employee.fullName, e.room?.code].filter(Boolean).join(" · ")}</span>
                  </span>
                ) : (
                  <span className="text-muted-foreground">{t("empty")}</span>
                )}
              </li>
            );
          })}
        </ol>
      </div>
      <div className="hidden md:block">
        <RoutineGrid periods={q.data.periods} entries={q.data.entries} highlightDay={todayDow} />
      </div>
    </>
  );
}
