"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Loader2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { SubjectOutcome } from "@shikkhadesk/shared";
import { EmptyBlock, ErrorBlock, LoadingBlock, toastError } from "@/components/app/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api, downloadFile } from "@/lib/client/api";
import { useMoney } from "@/lib/client/finance";
import { PortalPage, type PortalChild } from "@/lib/client/portal";
import { cn } from "@/lib/utils";

type Named = { name: string; nameBn: string | null };
interface PortalResult {
  resultId: string; gpa: number; letter: string; isPass: boolean; rank: number | null; totalObtained: number; totalFull: number; percentage: number; revision: number;
  publishedAt: string; academicYear: string; rollNo: number | null;
  exam: { id: string; code: string; name: string; nameBn: string | null };
  class: Named; section: Named;
  subjects: SubjectOutcome[];
  grading: { scale: string; maxGradePoint: number; bands: { letter: string; minPercent: number; gradePoint: number }[] };
}
interface Results {
  results: PortalResult[];
  subjectNames: Record<string, Named>;
  componentNames: Record<string, string>;
}

/**
 * FR-075 – FR-077: published results only. The API filters DRAFT / REVIEWED / APPROVED results
 * in its query and pins every read to the signed-in student or the guardian's linked child.
 */
export function PortalResults() {
  const t = useTranslations("nav");
  return <PortalPage title={t("portalResults")}>{(child) => <List child={child} />}</PortalPage>;
}

function List({ child }: { child: PortalChild }) {
  const t = useTranslations("portal");
  const q = useQuery({ queryKey: ["portal-results", child.id], queryFn: () => api<Results>(`tenant/portal/students/${child.id}/results`) });
  if (q.isLoading) return <LoadingBlock rows={6} />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data.results.length) return <EmptyBlock>{t("noResults")}</EmptyBlock>;
  return (
    <div className="space-y-4">
      {q.data.results.map((r) => <ResultCard key={r.resultId} r={r} data={q.data} childId={child.id} />)}
    </div>
  );
}

function ResultCard({ r, data, childId }: { r: PortalResult; data: Results; childId: string }) {
  const t = useTranslations("portal");
  const te = useTranslations("exams");
  const lang = useLocale();
  const bn = lang === "bn";
  const { fmt } = useMoney();
  const [busy, setBusy] = useState(false);
  const local = (x: Named) => (bn && x.nameBn ? x.nameBn : x.name);
  const n = (v: number) => fmt.number(v, "data", { maximumFractionDigits: 2 });
  const n2 = (v: number) => fmt.number(v, "data", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const download = async () => {
    setBusy(true);
    try {
      await downloadFile(`tenant/portal/students/${childId}/results/${r.resultId}/transcript.pdf?lang=${bn ? "bn" : "en"}`, `transcript-${r.exam.code}.pdf`);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <article aria-labelledby={`res-${r.resultId}`} className="overflow-hidden rounded-2xl border bg-card">
      <header className="flex flex-wrap items-start gap-3 border-b p-4">
        <div className="min-w-0 flex-1">
          <h2 id={`res-${r.resultId}`} className="font-semibold">{local(r.exam)}</h2>
          <p className="text-xs text-muted-foreground">
            {local(r.class)} · {local(r.section)}{r.rollNo != null && ` · ${t("roll", { roll: fmt.number(r.rollNo, "text") })}`} · {t("publishedOn", { date: fmt.date(new Date(r.publishedAt), "text") })}
            {r.revision > 0 && <Badge variant="outline" className="ml-2">{t("revised")}</Badge>}
          </p>
        </div>
        <div className="text-right">
          <p className={cn("text-3xl leading-none font-bold", r.isPass ? "text-success" : "text-destructive")}>{r.letter}</p>
          <Badge variant={r.isPass ? "success" : "destructive"} className="mt-1.5">{r.isPass ? t("passed") : t("failed")}</Badge>
        </div>
      </header>

      <dl className="grid grid-cols-2 divide-x divide-y border-b text-center sm:grid-cols-4 sm:divide-y-0">
        {[
          [te("gpa"), `${n2(r.gpa)}`, `/ ${n2(r.grading.maxGradePoint)}`],
          [te("total"), `${n(r.totalObtained)}`, `/ ${n(r.totalFull)}`],
          ["%", `${n2(r.percentage)}%`, ""],
          [t("positionLabel"), r.rank ? fmt.number(r.rank, "data") : "—", ""],
        ].map(([label, value, sub]) => (
          <div key={label} className="px-2 py-2.5">
            <dt className="text-[11px] text-muted-foreground">{label}</dt>
            <dd className="num text-lg font-semibold">{value}<span className="ml-0.5 text-xs font-normal text-muted-foreground">{sub}</span></dd>
          </div>
        ))}
      </dl>

      <table className="w-full text-sm">
        <caption className="sr-only">{t("subjects")}</caption>
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="px-4 py-2 text-left font-semibold">{t("subjects")}</th>
            <th scope="col" className="px-2 py-2 text-right font-semibold">{t("marks")}</th>
            <th scope="col" className="px-2 py-2 text-right font-semibold">{t("grade")}</th>
            <th scope="col" className="px-4 py-2 text-right font-semibold">{t("gp")}</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {r.subjects.map((s) => {
            const name = data.subjectNames[s.subjectId];
            return (
              <tr key={s.examSubjectId} className="align-top">
                <td className="px-4 py-2">
                  <span className="font-medium">{name ? local(name) : s.name}</span>
                  {s.isOptional && <span className="ml-1 text-xs text-muted-foreground">({t("optional")})</span>}
                  {/* FR-077 assessment component breakdown (CQ / MCQ / practical…) */}
                  <ul className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                    {s.components.map((c) => (
                      <li key={c.id} className={cn(c.failed && "text-destructive")}>
                        {data.componentNames[c.id] ?? c.code}{" "}
                        <span className="num">{c.isAbsent ? te("absent") : `${n(c.value ?? 0)}/${n(c.maxMarks)}`}</span>
                        {c.failed && <span className="sr-only"> ({t("componentFailed")})</span>}
                      </li>
                    ))}
                  </ul>
                </td>
                <td className="num px-2 py-2 text-right">{s.absent ? te("absent") : `${n(s.obtained)}/${n(s.full)}`}</td>
                <td className={cn("px-2 py-2 text-right font-semibold", !s.isPass && "text-destructive")}>{s.letter}</td>
                <td className="num px-4 py-2 text-right">{n2(s.gradePoint)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <footer className="flex flex-wrap items-center gap-2 border-t bg-muted/30 px-4 py-3">
        <details className="min-w-0 flex-1 text-xs text-muted-foreground">
          <summary className="cursor-pointer select-none">{t("gradingScale")}: {r.grading.scale}</summary>
          <p className="mt-1 flex flex-wrap gap-x-3">
            {r.grading.bands.map((b) => <span key={b.letter} className="num">{b.letter} ≥ {n(b.minPercent)}% → {n2(b.gradePoint)}</span>)}
          </p>
        </details>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void download()}>
          {busy ? <Loader2 className="animate-spin" /> : <Download />} {t("downloadTranscript")}
        </Button>
      </footer>
    </article>
  );
}
