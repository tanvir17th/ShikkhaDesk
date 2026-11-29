"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { gradingVersionSchema } from "@shikkhadesk/shared";
import { GradingStatusBadge } from "@/components/app/badges";
import { ErrorBlock, LoadingBlock, PageBody, PageHeader, Section } from "@/components/app/page";
import { CriticalConfirmDialog } from "@/components/patterns/confirm-dialogs";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { useApiMutation } from "@/lib/client/mutate";
import { useGrading } from "@/lib/client/refs";
import { useCan } from "@/lib/client/session";
import type { GradingScale, GradingVersion } from "@/lib/client/types";

/** FR-022 / BR-005: versioned scales; published versions are read-only (also enforced in PostgreSQL). */
export default function GradingPage() {
  const t = useTranslations("academics");
  const grading = useGrading();
  return (
    <>
      <PageHeader title={t("gradingTitle")} description={t("frozenHint")} />
      <PageBody>
        {grading.isLoading ? <LoadingBlock /> : grading.error ? <ErrorBlock error={grading.error} onRetry={() => grading.refetch()} /> : grading.data?.map((s) => <ScaleCard key={s.id} scale={s} />)}
      </PageBody>
    </>
  );
}

function ScaleCard({ scale }: { scale: GradingScale }) {
  const t = useTranslations("academics");
  const can = useCan();
  const { run, pending } = useApiMutation([["grading"]]);
  const draft = scale.versions.find((v) => v.status === "DRAFT");
  const latest = scale.versions.find((v) => v.status === "PUBLISHED") ?? scale.versions[0];
  const startDraft = () =>
    run(`tenant/grading-scales/${scale.id}/versions`, "POST", {
      effectiveFrom: new Date().toISOString().slice(0, 10),
      bands: latest!.bands.map(({ letter, minPercent, gradePoint, isPass }) => ({ letter, minPercent, gradePoint, isPass })),
    });
  return (
    <Section
      title={`${scale.name} · ${scale.code} · max ${scale.maxGradePoint.toFixed(2)}`}
      actions={can("academic.manage") && !draft && <Button size="sm" variant="outline" onClick={startDraft} disabled={pending}><Plus /> {t("newVersion")}</Button>}
    >
      <div className="grid gap-4 p-4 xl:grid-cols-2">
        {draft && can("academic.manage") && <DraftEditor scaleMax={scale.maxGradePoint} version={draft} />}
        {scale.versions.filter((v) => v.status !== "DRAFT").map((v) => <VersionTable key={v.id} version={v} />)}
      </div>
    </Section>
  );
}

function VersionTable({ version }: { version: GradingVersion }) {
  const t = useTranslations("academics");
  return (
    <div className="overflow-hidden rounded-lg border">
      <div className="flex items-center justify-between gap-2 border-b bg-surface-muted px-3 py-2 text-sm">
        <span className="font-medium">{t("version", { n: version.version })} · {t("effectiveFrom")} {version.effectiveFrom}</span>
        <GradingStatusBadge status={version.status} />
      </div>
      <table className="w-full text-sm">
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-1.5 text-left font-semibold">{t("letter")}</th>
            <th className="px-3 py-1.5 text-right font-semibold">{t("range")}</th>
            <th className="px-3 py-1.5 text-right font-semibold">{t("gradePoint")}</th>
            <th className="px-3 py-1.5 text-center font-semibold">{t("pass")}</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {version.bands.map((b) => (
            <tr key={b.id}>
              <td className="px-3 py-1.5 font-semibold">{b.letter}</td>
              <td className="px-3 py-1.5 num">{b.minPercent}–{b.maxPercent}</td>
              <td className="px-3 py-1.5 num">{b.gradePoint.toFixed(2)}</td>
              <td className="px-3 py-1.5 text-center">{b.isPass ? "✓" : "✗"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DraftEditor({ version, scaleMax }: { version: GradingVersion; scaleMax: number }) {
  const t = useTranslations("academics");
  const tc = useTranslations("common");
  const { run, pending } = useApiMutation([["grading"]]);
  const [effectiveFrom, setEffectiveFrom] = useState(version.effectiveFrom);
  const [bands, setBands] = useState(version.bands.map(({ letter, minPercent, gradePoint, isPass }) => ({ letter, minPercent: String(minPercent), gradePoint: String(gradePoint), isPass })));
  const parsed = gradingVersionSchema.safeParse({ effectiveFrom, bands: bands.map((b) => ({ ...b, minPercent: Number(b.minPercent), gradePoint: Number(b.gradePoint) })) });
  const overMax = parsed.success && parsed.data.bands.some((b) => b.gradePoint > scaleMax);
  const problem = !parsed.success ? parsed.error.issues[0]?.message : overMax ? `≤ ${scaleMax}` : null;
  const patch = (i: number, k: string, v: string | boolean) => setBands((bs) => bs.map((b, j) => (j === i ? { ...b, [k]: v } : b)));

  return (
    <div className="overflow-hidden rounded-lg border border-warning/50">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-warning-subtle px-3 py-2 text-sm text-warning-subtle-foreground">
        <span className="font-medium">{t("version", { n: version.version })}</span>
        <GradingStatusBadge status="DRAFT" />
      </div>
      <div className="space-y-3 p-3">
        <label className="flex items-center gap-2 text-sm">
          {t("effectiveFrom")} <Input type="date" className="h-8 w-40" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} />
        </label>
        <p className="text-xs text-muted-foreground">{t("minHint")}</p>
        <table className="w-full text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="py-1 text-left font-semibold">{t("letter")}</th>
              <th className="py-1 text-left font-semibold">min %</th>
              <th className="py-1 text-left font-semibold">{t("gradePoint")}</th>
              <th className="py-1 text-center font-semibold">{t("pass")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {bands.map((b, i) => (
              <tr key={i}>
                <td className="py-1 pr-2"><Input aria-label={t("letter")} className="h-8 w-16" value={b.letter} onChange={(e) => patch(i, "letter", e.target.value)} /></td>
                <td className="py-1 pr-2"><Input aria-label="min %" inputMode="decimal" className="h-8 w-20 text-right tabular-nums" value={b.minPercent} onChange={(e) => patch(i, "minPercent", e.target.value)} /></td>
                <td className="py-1 pr-2"><Input aria-label={t("gradePoint")} inputMode="decimal" className="h-8 w-20 text-right tabular-nums" value={b.gradePoint} onChange={(e) => patch(i, "gradePoint", e.target.value)} /></td>
                <td className="py-1 text-center"><Checkbox aria-label={t("pass")} checked={b.isPass} onCheckedChange={(v) => patch(i, "isPass", !!v)} /></td>
                <td className="py-1"><Button size="icon-sm" variant="ghost" aria-label="Remove" onClick={() => setBands((bs) => bs.filter((_, j) => j !== i))}><Trash2 /></Button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <Button size="sm" variant="ghost" onClick={() => setBands((bs) => [...bs, { letter: "", minPercent: "", gradePoint: "", isPass: true }])}><Plus /> {t("addBand")}</Button>
        {problem && <p role="alert" className="text-xs text-destructive">{problem}</p>}
        <div className="flex flex-wrap gap-2 border-t pt-3">
          <Button size="sm" variant="ghost" onClick={() => run(`tenant/grading-versions/${version.id}`, "DELETE")}>{t("deleteDraft")}</Button>
          <Button size="sm" variant="outline" className="ml-auto" disabled={!!problem || pending} onClick={() => parsed.success && run(`tenant/grading-versions/${version.id}`, "PUT", parsed.data)}>{tc("save")}</Button>
          <CriticalConfirmDialog
            tone="primary"
            trigger={<Button size="sm" disabled={!!problem}>{t("publish")}</Button>}
            title={t("publishTitle", { n: version.version })}
            impact={[t("publishImpact1", { n: version.version, date: effectiveFrom }), t("publishImpact2"), t("publishImpact3")]}
            confirmPhrase="PUBLISH"
            actionLabel={t("publish")}
            onConfirm={async () => {
              if (parsed.success) await run(`tenant/grading-versions/${version.id}`, "PUT", parsed.data);
              await run(`tenant/grading-versions/${version.id}/publish`, "POST");
            }}
          />
        </div>
      </div>
    </div>
  );
}
