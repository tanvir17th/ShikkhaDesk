"use client";

import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import type { SubjectOutcome } from "@shikkhadesk/shared";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/app/page";
import { Badge } from "@/components/ui/badge";
import { api } from "@/lib/client/api";
import { useMoney } from "@/lib/client/finance";
import { PortalPage, type PortalChild } from "@/lib/client/portal";
import { cn } from "@/lib/utils";

interface Results {
  results: {
    id: string; gpa: number; letter: string; isPass: boolean; rank: number | null; totalObtained: number; totalFull: number; percentage: number; revision: number;
    subjects: SubjectOutcome[];
    examClass: { publishedAt: string; class: { name: string; nameBn: string | null }; exam: { id: string; name: string; nameBn: string | null } };
  }[];
  subjectNames: Record<string, { name: string; nameBn: string | null }>;
}

/** FR-077: published results only (drafts never reach the portal — enforced by the API). */
export function PortalResults() {
  const t = useTranslations("nav");
  return <PortalPage title={t("portalResults")}>{(child) => <List child={child} />}</PortalPage>;
}

function List({ child }: { child: PortalChild }) {
  const t = useTranslations("portal");
  const te = useTranslations("exams");
  const lang = useLocale();
  const { fmt } = useMoney();
  const q = useQuery({ queryKey: ["portal-results", child.id], queryFn: () => api<Results>(`tenant/portal/students/${child.id}/results`) });
  if (q.isLoading) return <LoadingBlock rows={6} />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data.results.length) return <EmptyBlock>{t("noResults")}</EmptyBlock>;
  const bn = lang === "bn";
  const n2 = (v: number) => fmt.number(v, "data", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (
    <div className="space-y-4">
      {q.data.results.map((r) => (
        <article key={r.id} className="overflow-hidden rounded-2xl border bg-card">
          <header className="flex flex-wrap items-start gap-3 border-b p-4">
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold">{bn && r.examClass.exam.nameBn ? r.examClass.exam.nameBn : r.examClass.exam.name}</h2>
              <p className="text-xs text-muted-foreground">
                {bn && r.examClass.class.nameBn ? r.examClass.class.nameBn : r.examClass.class.name} · {t("publishedOn", { date: fmt.date(new Date(r.examClass.publishedAt), "text") })}
                {r.revision > 0 && <Badge variant="outline" className="ml-2">{t("revised")}</Badge>}
              </p>
            </div>
            <div className="text-right">
              <p className={cn("text-2xl font-bold", r.isPass ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400")}>{r.letter}</p>
              <p className="num text-xs text-muted-foreground">{te("gpa")} {n2(r.gpa)}{r.rank ? ` · #${r.rank}` : ""}</p>
            </div>
          </header>
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr><th className="px-4 py-2 text-left font-semibold">{t("subjects")}</th><th className="px-2 py-2 text-right font-semibold">{t("marks")}</th><th className="px-4 py-2 text-right font-semibold">{t("grade")}</th></tr>
            </thead>
            <tbody className="divide-y">
              {r.subjects.map((s) => {
                const name = q.data.subjectNames[s.subjectId];
                return (
                  <tr key={s.examSubjectId}>
                    <td className="px-4 py-2">{name ? (bn && name.nameBn ? name.nameBn : name.name) : s.name}{s.isOptional && <span className="ml-1 text-xs text-muted-foreground">(4th)</span>}</td>
                    <td className="num px-2 py-2 text-right">{s.absent ? te("absent") : `${fmt.number(s.obtained, "data")}/${s.full}`}</td>
                    <td className={cn("px-4 py-2 text-right font-semibold", !s.isPass && "text-red-700 dark:text-red-400")}>{s.letter}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t font-semibold">
              <tr><td className="px-4 py-2">{te("total")}</td><td className="num px-2 py-2 text-right">{n2(r.totalObtained)}/{r.totalFull}</td><td className="num px-4 py-2 text-right">{n2(r.percentage)}%</td></tr>
            </tfoot>
          </table>
        </article>
      ))}
    </div>
  );
}
