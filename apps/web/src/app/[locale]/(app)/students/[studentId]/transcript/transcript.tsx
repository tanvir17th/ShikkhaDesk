"use client";

import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Printer } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { createFormatter } from "@shikkhadesk/locale";
import type { SubjectOutcome } from "@shikkhadesk/shared";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/app/page";
import { PdfButton } from "@/components/app/pdf-button";
import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { api, qs } from "@/lib/client/api";
import { useToday } from "@/lib/client/today";
import { fileUrl } from "@/lib/client/upload";
import { cn } from "@/lib/utils";

interface TranscriptData {
  institution: { name: string; nameBn: string | null; eiin: string | null; addressLine: string | null; district: string | null; logoFileId: string | null };
  subjectNames: Record<string, { name: string; nameBn: string | null }>;
  student: { fullName: string; fullNameBn: string | null; studentNo: string; dateOfBirth: string; guardianName: string | null };
  transcripts: {
    resultId: string; gpa: number; letter: string; isPass: boolean; rank: number | null; totalObtained: number; totalFull: number; percentage: number; revision: number;
    status: string; publishedAt: string | null; exam: { id: string; code: string; name: string; nameBn: string | null; startDate: string; endDate: string };
    class: { name: string; nameBn: string | null }; section: { name: string; nameBn: string | null }; rollNo: number | null; academicYear: string;
    subjects: SubjectOutcome[];
    grading: { scale: string; version: number; maxGradePoint: number; bands: { letter: string; minPercent: number; gradePoint: number; isPass: boolean }[] };
  }[];
}

/**
 * FR-060 printable mark sheet. Rendered inside a `.light` scope on screen (paper preview)
 * and printed with light tokens even in dark mode (see ui-tokens print block).
 */
export function Transcript({ studentId }: { studentId: string }) {
  const t = useTranslations("transcript");
  const lang = useLocale();
  const params = useSearchParams();
  const examId = params.get("exam") ?? undefined;
  const today = useToday();
  const q = useQuery({ queryKey: ["transcript", studentId, examId], queryFn: () => api<TranscriptData>(`tenant/students/${studentId}/transcript${qs({ examId })}`) });
  const logo = useQuery({
    queryKey: ["transcript-logo", q.data?.institution.logoFileId],
    enabled: !!q.data?.institution.logoFileId,
    queryFn: () => fileUrl(q.data!.institution.logoFileId!),
    staleTime: 90_000,
  });
  const fmt = createFormatter(lang === "bn" ? "bn" : "en");
  const n2 = (v: number) => fmt.number(v, "data", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  if (q.isLoading) return <LoadingBlock rows={12} />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const bn = lang === "bn";

  return (
    <div className="px-4 py-6 lg:px-8 print:p-0">
      <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
        <Button variant="ghost" size="sm" asChild>
          <Link href={`/students/${studentId}`}><ArrowLeft /> {bn && d.student.fullNameBn ? d.student.fullNameBn : d.student.fullName}</Link>
        </Button>
        {d.transcripts.length > 0 && (
          <span className="ml-auto flex gap-2">
            <Button size="sm" variant="outline" onClick={() => window.print()}><Printer /> {t("print")}</Button>
            <PdfButton path={`tenant/students/${studentId}/transcript.pdf${qs({ examId })}`} fileName={`transcript-${d.student.studentNo}.pdf`} label={t("downloadPdf")} />
          </span>
        )}
      </div>
      {!d.transcripts.length ? <EmptyBlock>{t("none")}</EmptyBlock> : d.transcripts.map((tr) => (
        <article
          key={tr.resultId}
          // Paper is always light: `.light` re-declares the light tokens for this subtree.
          className="light relative mx-auto mb-8 max-w-[210mm] break-after-page bg-card p-8 text-foreground shadow-sm ring-1 ring-border print:mb-0 print:max-w-none print:p-0 print:shadow-none print:ring-0"
        >
          {tr.status !== "PUBLISHED" && (
            <p className="mb-4 rounded border border-dashed border-warning bg-warning-subtle px-3 py-1.5 text-center text-xs font-semibold text-warning-subtle-foreground">{t("draftWatermark")}</p>
          )}
          <header className="flex items-center gap-4 border-b-2 border-primary pb-4">
            {logo.data ? (
              // eslint-disable-next-line @next/next/no-img-element -- presigned URL
              <img src={logo.data} alt="" className="size-16 object-contain" />
            ) : (
              <LogoMark className="size-14" />
            )}
            <div className="flex-1 text-center">
              <h1 className="text-xl font-bold tracking-tight">{bn && d.institution.nameBn ? d.institution.nameBn : d.institution.name}</h1>
              {!bn && d.institution.nameBn && <p lang="bn" className="text-sm">{d.institution.nameBn}</p>}
              <p className="text-xs text-muted-foreground">
                {[d.institution.addressLine, d.institution.district].filter(Boolean).join(", ")}
                {d.institution.eiin && ` · EIIN ${d.institution.eiin}`}
              </p>
              <p className="mt-2 inline-block rounded-full bg-primary px-4 py-0.5 text-sm font-semibold text-primary-foreground">{t("markSheet")}</p>
            </div>
            <div className="size-16" aria-hidden />
          </header>

          <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr_auto_1fr]">
            {[
              [t("student"), bn && d.student.fullNameBn ? d.student.fullNameBn : d.student.fullName],
              [t("studentId"), d.student.studentNo],
              [t("exam"), bn && tr.exam.nameBn ? tr.exam.nameBn : tr.exam.name],
              [t("year"), tr.academicYear],
              [t("class"), bn && tr.class.nameBn ? tr.class.nameBn : tr.class.name],
              [`${t("section")} · ${t("roll")}`, `${bn && tr.section.nameBn ? tr.section.nameBn : tr.section.name} · ${tr.rollNo ?? "—"}`],
              [t("guardian"), d.student.guardianName ?? "—"],
              [t("dob"), d.student.dateOfBirth],
            ].map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="font-medium">{v}</dd>
              </div>
            ))}
          </dl>

          <table className="mt-5 w-full border-collapse text-sm">
            <thead>
              <tr className="bg-secondary text-secondary-foreground">
                <th className="border border-border px-2 py-1.5 text-left">{t("subject")}</th>
                {tr.subjects[0]?.components.map((c) => <th key={c.code} className="border border-border px-2 py-1.5 text-right">{c.code}</th>)}
                <th className="border border-border px-2 py-1.5 text-right">{t("marks")}</th>
                <th className="border border-border px-2 py-1.5 text-right">{t("full")}</th>
                <th className="border border-border px-2 py-1.5 text-center">{t("letter")}</th>
                <th className="border border-border px-2 py-1.5 text-right">{t("gp")}</th>
              </tr>
            </thead>
            <tbody>
              {tr.subjects.map((s) => (
                <tr key={s.examSubjectId} className={cn(!s.isPass && "bg-destructive-subtle/50")}>
                  <td className="border border-border px-2 py-1">
                    {bn ? (d.subjectNames[s.subjectId]?.nameBn ?? s.name) : (d.subjectNames[s.subjectId]?.name ?? s.name)}
                    {s.isOptional && <span className="ml-1 text-xs text-muted-foreground">({t("optional")})</span>}
                  </td>
                  {s.components.map((c) => (
                    <td key={c.code} className={cn("border border-border px-2 py-1 text-right tabular-nums", c.failed && "font-semibold text-destructive")}>
                      {c.isAbsent ? t("absent") : c.value == null ? "—" : fmt.number(c.value)}
                    </td>
                  ))}
                  <td className="border border-border px-2 py-1 text-right tabular-nums">{fmt.number(s.obtained)}</td>
                  <td className="border border-border px-2 py-1 text-right tabular-nums">{fmt.number(s.full)}</td>
                  <td className={cn("border border-border px-2 py-1 text-center font-semibold", !s.isPass && "text-destructive")}>{s.letter}</td>
                  <td className="border border-border px-2 py-1 text-right tabular-nums">{n2(s.gradePoint)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <td className="border border-border px-2 py-1.5" colSpan={1 + (tr.subjects[0]?.components.length ?? 0)}>{t("total")}</td>
                <td className="border border-border px-2 py-1.5 text-right tabular-nums">{fmt.number(tr.totalObtained)}</td>
                <td className="border border-border px-2 py-1.5 text-right tabular-nums">{fmt.number(tr.totalFull)}</td>
                <td className="border border-border px-2 py-1.5 text-center">{tr.letter}</td>
                <td className="border border-border px-2 py-1.5 text-right tabular-nums">{n2(tr.gpa)}</td>
              </tr>
            </tfoot>
          </table>

          <div className="mt-4 grid items-start gap-4 sm:grid-cols-[1fr_auto]">
            <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
              <Summary label={t("gpa")} value={n2(tr.gpa)} strong />
              <Summary label={t("letter")} value={tr.letter} strong />
              <Summary label={t("result")} value={tr.isPass ? t("passed") : t("failed")} tone={tr.isPass ? "text-success" : "text-destructive"} />
              <Summary label={t("position")} value={tr.rank ? fmt.number(tr.rank) : "—"} />
            </div>
            <table className="text-[11px]">
              <caption className="pb-1 text-left font-semibold">{t("legend")}</caption>
              <tbody>
                {tr.grading.bands.map((b, i) => (
                  <tr key={b.letter}>
                    <td className="pr-2 font-semibold">{b.letter}</td>
                    <td className="pr-2 tabular-nums">{b.minPercent}–{i === 0 ? 100 : tr.grading.bands[i - 1]!.minPercent - 1}%</td>
                    <td className="tabular-nums">{b.gradePoint.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <footer className="mt-12 grid grid-cols-2 gap-12 text-center text-xs">
            <div className="border-t border-foreground/60 pt-1">{t("classTeacher")}</div>
            <div className="border-t border-foreground/60 pt-1">{t("principal")}</div>
          </footer>
          <p className="mt-6 text-center text-[10px] text-muted-foreground">
            {t("footer", {
              scale: tr.grading.scale,
              version: tr.grading.version,
              revision: tr.revision ? t("revisionNote", { n: tr.revision }) : "",
              status: tr.status,
              date: today,
            })}
          </p>
        </article>
      ))}
    </div>
  );
}

function Summary({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: string }) {
  return (
    <div className="rounded-lg border border-border p-2 text-center">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className={cn("tabular-nums", strong ? "text-lg font-bold" : "font-semibold", tone)}>{value}</p>
    </div>
  );
}
