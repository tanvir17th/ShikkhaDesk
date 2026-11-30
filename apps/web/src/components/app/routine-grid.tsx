"use client";

import { useLocale, useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

export interface RoutinePeriod { number: number; label: string | null; startTime: string; endTime: string; isBreak: boolean }
export interface RoutineEntry {
  id: string; dayOfWeek: number; period: number;
  subject: { code: string; name: string; nameBn: string | null };
  teacher: { id?: string; employee: { fullName: string; fullNameBn: string | null } } | null;
  room: { id?: string; code: string } | null;
  section?: { name: string; class: { name: string; nameBn: string | null } };
}

/** Week × period grid. Read-only unless `onCell` is given (the builder). */
export function RoutineGrid({
  periods, entries, days = [0, 1, 2, 3, 4], highlightDay, onCell, showSection, conflictCells,
}: {
  periods: RoutinePeriod[];
  entries: RoutineEntry[];
  days?: number[];
  highlightDay?: number;
  onCell?: (day: number, period: number, entry: RoutineEntry | undefined) => void;
  showSection?: boolean;
  conflictCells?: Set<string>;
}) {
  const t = useTranslations("timetable");
  const lang = useLocale();
  const bn = lang === "bn";
  const at = new Map(entries.map((e) => [`${e.dayOfWeek}:${e.period}`, e]));
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full min-w-[640px] table-fixed border-collapse text-sm">
        <thead>
          <tr className="bg-surface-muted text-xs text-muted-foreground">
            <th scope="col" className="w-24 px-2 py-2 text-left font-semibold">{t("period")}</th>
            {days.map((d) => (
              <th key={d} scope="col" className={cn("px-2 py-2 text-left font-semibold", d === highlightDay && "text-primary")}>{t(`days.${d}` as "days.0")}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {periods.map((p) => (
            <tr key={p.number} className="border-t">
              <th scope="row" className="px-2 py-2 text-left align-top font-normal">
                <span className="block text-xs font-semibold">{p.isBreak ? (p.label ?? t("break")) : `${t("period")} ${p.number}`}</span>
                <span className="num block text-[11px] text-muted-foreground">{p.startTime}–{p.endTime}</span>
              </th>
              {p.isBreak ? (
                <td colSpan={days.length} className="bg-muted/40 px-2 py-2 text-center text-xs text-muted-foreground italic">{p.label ?? t("break")}</td>
              ) : (
                days.map((d) => {
                  const e = at.get(`${d}:${p.number}`);
                  const body = e ? (
                    <>
                      <span className="block truncate font-medium">{bn && e.subject.nameBn ? e.subject.nameBn : e.subject.name}</span>
                      <span className="block truncate text-[11px] text-muted-foreground">
                        {showSection && e.section ? `${e.section.class.name} ${e.section.name}` : (e.teacher ? (bn && e.teacher.employee.fullNameBn ? e.teacher.employee.fullNameBn : e.teacher.employee.fullName) : "")}
                        {e.room ? ` · ${e.room.code}` : ""}
                      </span>
                    </>
                  ) : (
                    <span className="text-xs text-muted-foreground/60">{onCell ? "+" : ""}</span>
                  );
                  const cls = cn(
                    "h-14 w-full rounded-md px-2 py-1.5 text-left align-top",
                    e ? "bg-primary/8 ring-1 ring-primary/15" : "",
                    d === highlightDay && "ring-primary/40",
                    conflictCells?.has(`${d}:${p.number}`) && "bg-destructive/10 ring-destructive/40",
                  );
                  return (
                    <td key={d} className="p-1 align-top">
                      {onCell ? (
                        <button type="button" className={cn(cls, "hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none")} onClick={() => onCell(d, p.number, e)}
                          aria-label={`${t(`days.${d}` as "days.0")} ${t("period")} ${p.number}: ${e ? e.subject.name : t("empty")}`}>
                          {body}
                        </button>
                      ) : (
                        <div className={cls}>{body}</div>
                      )}
                    </td>
                  );
                })
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
