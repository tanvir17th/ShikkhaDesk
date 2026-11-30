"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { ErrorBlock, LoadingBlock } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/client/api";
import { useMoney } from "@/lib/client/finance";
import { PortalPage, type PortalChild } from "@/lib/client/portal";
import { useToday } from "@/lib/client/today";
import { cn } from "@/lib/utils";

interface Month { month: string; days: { date: string; status: "PRESENT" | "ABSENT" | "LATE" | "EXCUSED"; remark: string | null }[]; summary: { present: number; late: number; absent: number; excused: number; rate: number | null } }

const TONE: Record<string, string> = {
  PRESENT: "bg-emerald-500/15 text-emerald-800 ring-emerald-500/30 dark:text-emerald-300",
  LATE: "bg-amber-500/15 text-amber-800 ring-amber-500/30 dark:text-amber-300",
  ABSENT: "bg-red-500/15 text-red-800 ring-red-500/30 dark:text-red-300",
  EXCUSED: "bg-sky-500/15 text-sky-800 ring-sky-500/30 dark:text-sky-300",
};

/** FR-076: month calendar of daily roll-call attendance. Status = colour AND letter. */
export function PortalAttendance() {
  const t = useTranslations("nav");
  return <PortalPage title={t("portalAttendance")}>{(child) => <Calendar child={child} />}</PortalPage>;
}

function shift(month: string, by: number) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function Calendar({ child }: { child: PortalChild }) {
  const t = useTranslations("portal");
  const ts = useTranslations("attendance.statuses");
  const tt = useTranslations("timetable");
  const lang = useLocale();
  const today = useToday();
  const { fmt } = useMoney();
  const [month, setMonth] = useState<string | null>(null);
  const current = month ?? today.slice(0, 7);
  const q = useQuery({
    queryKey: ["portal-attendance", child.id, current],
    enabled: !!current,
    queryFn: () => api<Month>(`tenant/portal/students/${child.id}/attendance?month=${current}`),
  });
  if (!current || q.isLoading) return <LoadingBlock rows={6} />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const [y, m] = current.split("-").map(Number) as [number, number];
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const byDate = new Map(q.data.days.map((d) => [d.date, d]));
  const label = new Intl.DateTimeFormat(lang === "bn" ? "bn-BD" : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
  const s = q.data.summary;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-4 gap-2 text-center">
        {(["present", "late", "absent", "excused"] as const).map((k) => (
          <div key={k} className={cn("rounded-xl p-2 ring-1", TONE[k.toUpperCase()])}>
            <p className="num text-lg font-semibold">{s[k]}</p>
            <p className="text-[11px]">{t(k)}</p>
          </div>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">{t("rate")}: <strong className="num text-foreground">{s.rate == null ? "—" : `${fmt.number(s.rate, "data", { maximumFractionDigits: 1 })}%`}</strong></p>
      <div className="rounded-2xl border bg-card p-3">
        <div className="mb-2 flex items-center justify-between">
          <Button variant="ghost" size="icon-sm" aria-label={t("prevMonth")} onClick={() => setMonth(shift(current, -1))}><ChevronLeft /></Button>
          <p className="font-semibold">{label}</p>
          <Button variant="ghost" size="icon-sm" aria-label={t("nextMonth")} disabled={current >= today.slice(0, 7)} onClick={() => setMonth(shift(current, 1))}><ChevronRight /></Button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-muted-foreground" aria-hidden>
          {[0, 1, 2, 3, 4, 5, 6].map((d) => <span key={d}>{tt(`daysShort.${d}` as "daysShort.0")}</span>)}
        </div>
        <ol className="mt-1 grid grid-cols-7 gap-1">
          {Array.from({ length: first }, (_, i) => <li key={`b${i}`} aria-hidden />)}
          {Array.from({ length: daysIn }, (_, i) => {
            const date = `${current}-${String(i + 1).padStart(2, "0")}`;
            const rec = byDate.get(date);
            return (
              <li key={date}
                title={rec ? `${date}: ${ts(rec.status)}${rec.remark ? ` — ${rec.remark}` : ""}` : date}
                className={cn("flex aspect-square flex-col items-center justify-center rounded-lg text-xs", rec ? `ring-1 ${TONE[rec.status]}` : "text-muted-foreground", date === today && "outline-2 outline-primary")}>
                <span className="num">{fmt.number(i + 1, "text")}</span>
                {rec && <span className="text-[10px] font-semibold" aria-hidden>{t(`letters.${rec.status}`)}</span>}
                <span className="sr-only">{rec ? ts(rec.status) : ""}</span>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
