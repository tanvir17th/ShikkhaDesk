"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Plus, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { createExamSchema } from "@shikkhadesk/shared";
import { ErrorBlock, Field, LoadingBlock, PageBody, PageHeader, Section, toastError } from "@/components/app/page";
import { ResultStatusBadge } from "@/components/app/result-badge";
import { FormDialog } from "@/components/app/simple-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Link, useRouter } from "@/i18n/navigation";
import { api, ApiError, qs } from "@/lib/client/api";
import { localName, useClasses, useGrading, useYears } from "@/lib/client/refs";
import { useCan, useInstitutionId } from "@/lib/client/session";
import type { ExamListItem } from "@/lib/client/types";
import { useUrlState } from "@/lib/client/url-state";
import { cn } from "@/lib/utils";

export function ExamsList() {
  const t = useTranslations("exams");
  const lang = useLocale();
  const can = useCan();
  const years = useYears();
  const url = useUrlState({ year: "" });
  const yearId = url.get("year") || years.data?.find((y) => y.isCurrent)?.id || "";
  const exams = useQuery({ queryKey: ["exams", yearId], enabled: !!yearId, queryFn: () => api<ExamListItem[]>(`tenant/exams${qs({ academicYearId: yearId })}`) });

  return (
    <>
      <PageHeader
        title={t("title")}
        actions={
          <>
            <Select value={yearId} onValueChange={(v) => url.set({ year: v })}>
              <SelectTrigger className="w-28" aria-label="Year"><SelectValue /></SelectTrigger>
              <SelectContent>{years.data?.map((y) => <SelectItem key={y.id} value={y.id}>{y.name}</SelectItem>)}</SelectContent>
            </Select>
            {can("exam.manage") && <CreateExamDialog yearId={yearId} />}
          </>
        }
      />
      <PageBody>
        {exams.isLoading ? <LoadingBlock /> : exams.error ? <ErrorBlock error={exams.error} onRetry={() => exams.refetch()} /> : !exams.data?.length ? (
          <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">{t("noExams")}</p>
        ) : (
          exams.data.map((e) => (
            <Section
              key={e.id}
              title={`${lang === "bn" && e.nameBn ? e.nameBn : e.name} · ${e.code}`}
              actions={<Badge variant="outline">{t("pinned", { scale: e.gradingVersion.gradingScale.code, version: e.gradingVersion.version })}</Badge>}
            >
              <p className="border-b px-4 py-2 text-xs text-muted-foreground">
                {e.startDate} → {e.endDate}
                {e.term && ` · ${localName(lang, e.term)}`}
              </p>
              <ul className="divide-y">
                {e.classes.map((c) => (
                  <li key={c.id}>
                    <Link href={`/exams/classes/${c.id}`} className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none">
                      <span className="flex-1 font-medium">{localName(lang, c.class)}</span>
                      <span className="text-xs text-muted-foreground tabular-nums">{c._count.results} {t("results").toLowerCase()}</span>
                      <ResultStatusBadge status={c.resultStatus} />
                      <ChevronRight className="size-4 text-muted-foreground" />
                    </Link>
                  </li>
                ))}
              </ul>
            </Section>
          ))
        )}
      </PageBody>
    </>
  );
}

type Comp = { code: string; name: string; maxMarks: string; passMarks: string; weight: string };
const DEFAULT_COMPONENTS: Comp[] = [
  { code: "CQ", name: "Creative (CQ)", maxMarks: "70", passMarks: "23", weight: "70" },
  { code: "MCQ", name: "Multiple choice", maxMarks: "30", passMarks: "10", weight: "30" },
];

function CreateExamDialog({ yearId }: { yearId: string }) {
  const t = useTranslations("exams");
  const tc = useTranslations("common");
  const lang = useLocale();
  const qc = useQueryClient();
  const router = useRouter();
  const { institution } = useInstitutionId();
  const years = useYears();
  const classes = useClasses();
  const grading = useGrading();
  const year = years.data?.find((y) => y.id === yearId);
  const [v, setV] = useState({ code: "", name: "", nameBn: "", startDate: "", endDate: "", termId: "", gradingScaleId: "" });
  const [classIds, setClassIds] = useState<string[]>([]);
  const [components, setComponents] = useState<Comp[]>(DEFAULT_COMPONENTS);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const weightSum = components.reduce((s, c) => s + (Number(c.weight) || 0), 0);
  const scaleId = v.gradingScaleId || grading.data?.[0]?.id || "";

  const submit = async () => {
    const parsed = createExamSchema.safeParse({
      institutionId: institution?.id, academicYearId: yearId, termId: v.termId || null, code: v.code, name: v.name, nameBn: v.nameBn || null,
      startDate: v.startDate, endDate: v.endDate, gradingScaleId: scaleId, classIds,
      components: components.map((c) => ({ code: c.code, name: c.name, maxMarks: Number(c.maxMarks), passMarks: c.passMarks ? Number(c.passMarks) : null, weight: Number(c.weight) })),
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues) next[String(i.path[0] ?? "_")] ??= i.message;
      setErrors(next);
      return false;
    }
    setPending(true);
    try {
      const r = await api<{ id: string }>("tenant/exams", { method: "POST", body: parsed.data });
      void qc.invalidateQueries({ queryKey: ["exams"] });
      const exams = await api<ExamListItem[]>(`tenant/exams${qs({ academicYearId: yearId })}`);
      const first = exams.find((e) => e.id === r.id)?.classes[0];
      if (first) router.push(`/exams/classes/${first.id}`);
      return true;
    } catch (e) {
      if (e instanceof ApiError) setErrors(e.fieldErrors());
      toastError(e);
      return false;
    } finally {
      setPending(false);
    }
  };

  const text = (k: keyof typeof v, label: string, extra: React.ComponentProps<"input"> = {}) => (
    <Field id={`e-${k}`} label={label} error={errors[k]}>
      <Input id={`e-${k}`} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} {...extra} />
    </Field>
  );

  return (
    <FormDialog wide trigger={<Button><Plus /> {t("create")}</Button>} title={t("create")} pending={pending} onSubmit={submit}>
      <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
        {text("code", t("code"), { placeholder: "AN-2026" })}
        {text("name", t("name"))}
      </div>
      {text("nameBn", tc("nameBn"), { lang: "bn" })}
      <div className="grid gap-4 sm:grid-cols-4">
        {text("startDate", tc("startDate"), { type: "date", min: year?.startDate, max: year?.endDate })}
        {text("endDate", tc("endDate"), { type: "date", min: year?.startDate, max: year?.endDate })}
        <Field id="e-term" label={t("term")}>
          <Select value={v.termId} onValueChange={(x) => setV({ ...v, termId: x })}>
            <SelectTrigger id="e-term" className="w-full"><SelectValue placeholder="—" /></SelectTrigger>
            <SelectContent>{year?.terms.map((term) => <SelectItem key={term.id} value={term.id}>{localName(lang, term)}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        <Field id="e-grading" label={t("grading")}>
          <Select value={scaleId} onValueChange={(x) => setV({ ...v, gradingScaleId: x })}>
            <SelectTrigger id="e-grading" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{grading.data?.map((g) => <SelectItem key={g.id} value={g.id}>{g.code}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
      </div>
      <Field id="e-classes" label={t("classes")} error={errors.classIds}>
        <div className="flex flex-wrap gap-2">
          {classes.data?.filter((c) => c.isActive && c.subjects.length).map((c) => (
            <label key={c.id} className="flex items-center gap-1.5 rounded-md border px-2 py-1 text-sm">
              <Checkbox checked={classIds.includes(c.id)} onCheckedChange={(on) => setClassIds((ids) => (on ? [...ids, c.id] : ids.filter((x) => x !== c.id)))} />
              {localName(lang, c)}
            </label>
          ))}
        </div>
      </Field>
      <div className="space-y-2">
        <p className="text-sm font-medium">{t("components")}</p>
        <table className="w-full text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="pb-1 text-left font-semibold">{t("code")}</th>
              <th className="pb-1 text-left font-semibold">{tc("name")}</th>
              <th className="pb-1 text-left font-semibold">{t("maxMarks")}</th>
              <th className="pb-1 text-left font-semibold">{t("passMarks")}</th>
              <th className="pb-1 text-left font-semibold">{t("weight")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {components.map((c, i) => (
              <tr key={i}>
                {(["code", "name", "maxMarks", "passMarks", "weight"] as const).map((k) => (
                  <td key={k} className="py-1 pr-2">
                    <Input aria-label={k} className={cn("h-8", k !== "name" && k !== "code" && "w-20 text-right tabular-nums")} inputMode={k === "name" || k === "code" ? undefined : "decimal"} value={c[k]} onChange={(e) => setComponents((cs) => cs.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} />
                  </td>
                ))}
                <td><Button size="icon-sm" variant="ghost" aria-label="Remove" onClick={() => setComponents((cs) => cs.filter((_, j) => j !== i))}><Trash2 /></Button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Button type="button" size="xs" variant="ghost" onClick={() => setComponents((cs) => [...cs, { code: "PR", name: "Practical", maxMarks: "25", passMarks: "8", weight: "0" }])}><Plus /> {t("addComponent")}</Button>
          <span className={cn("ml-auto tabular-nums", Math.abs(weightSum - 100) > 0.001 ? "text-destructive" : "text-success")}>Σ {weightSum}%</span>
        </div>
        <p className="text-xs text-muted-foreground">{t("weightsHint")}</p>
        {errors.components && <p className="text-xs text-destructive">{errors.components}</p>}
      </div>
    </FormDialog>
  );
}
