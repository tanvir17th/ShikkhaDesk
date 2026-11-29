"use client";

import { Plus, Star } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { academicYearSchema, termSchema } from "@shikkhadesk/shared";
import { ErrorBlock, Field, LoadingBlock, PageBody, PageHeader, Section } from "@/components/app/page";
import { FormDialog } from "@/components/app/simple-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useZodForm } from "@/lib/client/form";
import { useApiMutation } from "@/lib/client/mutate";
import { localName, useYears } from "@/lib/client/refs";
import { useCan, useInstitutionId } from "@/lib/client/session";
import { useToday } from "@/lib/client/today";
import { useEffect } from "react";
import type { AcademicYear } from "@/lib/client/types";

/** FR-020: years and terms; overlap rules are enforced by PostgreSQL and explained here. */
export default function YearsPage() {
  const t = useTranslations("academics");
  const can = useCan();
  const years = useYears();
  const { run } = useApiMutation([["years"]]);
  return (
    <>
      <PageHeader title={t("yearsTitle")} description={t("overlapHint")} actions={can("academic.manage") && <YearDialog />} />
      <PageBody>
        {years.isLoading ? (
          <LoadingBlock />
        ) : years.error ? (
          <ErrorBlock error={years.error} onRetry={() => years.refetch()} />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {years.data?.map((y) => (
              <Section
                key={y.id}
                title={`${y.name} · ${y.startDate} → ${y.endDate}`}
                actions={
                  <div className="flex items-center gap-2">
                    {y.isCurrent ? (
                      <Badge variant="success"><Star /> {t("current")}</Badge>
                    ) : (
                      can("academic.manage") && <Button size="xs" variant="outline" onClick={() => run(`tenant/academic-years/${y.id}/make-current`, "POST")}>{t("makeCurrent")}</Button>
                    )}
                    {can("academic.manage") && <TermDialog year={y} />}
                  </div>
                }
              >
                <p className="border-b px-4 py-2 text-xs text-muted-foreground">{t("enrollments")}: <span className="num">{y._count.enrollments}</span></p>
                {y.terms.length ? (
                  <ol className="divide-y text-sm">
                    {y.terms.map((term) => (
                      <TermRow key={term.id} term={term} />
                    ))}
                  </ol>
                ) : (
                  <p className="p-4 text-center text-sm text-muted-foreground">{t("noTerms")}</p>
                )}
              </Section>
            ))}
          </div>
        )}
      </PageBody>
    </>
  );
}

function TermRow({ term }: { term: AcademicYear["terms"][number] }) {
  const lang = useLocale();
  return (
    <li className="flex items-center gap-3 px-4 py-2.5">
      <span className="flex size-6 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-secondary-foreground">{term.sequence}</span>
      <span className="flex-1 font-medium">{localName(lang, term)}</span>
      <span className="font-mono text-xs text-muted-foreground">{term.startDate} → {term.endDate}</span>
    </li>
  );
}

function YearDialog() {
  const t = useTranslations("academics");
  const tc = useTranslations("common");
  const { institution } = useInstitutionId();
  const today = useToday();
  const form = useZodForm(academicYearSchema, { isCurrent: false });
  useEffect(() => {
    if (!today || form.values.name) return;
    const y = Number(today.slice(0, 4)) + 1;
    form.setValues((v) => ({ ...v, name: String(y), startDate: `${y}-01-01`, endDate: `${y}-12-31` }));
  }, [today]); // eslint-disable-line react-hooks/exhaustive-deps
  const { run, pending } = useApiMutation([["years"]], form.setErrors);
  return (
    <FormDialog
      trigger={<Button><Plus /> {t("addYear")}</Button>}
      title={t("addYear")}
      description={t("overlapHint")}
      pending={pending}
      onSubmit={() => {
        const data = form.validate();
        return data ? run("tenant/academic-years", "POST", { ...data, institutionId: institution!.id }) : false;
      }}
    >
      <Field id="y-name" label={tc("name")} error={form.errors.name} required>
        <Input id="y-name" name="name" value={form.values.name ?? ""} onChange={(e) => form.set("name", e.target.value)} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="y-start" label={tc("startDate")} error={form.errors.startDate} required>
          <Input id="y-start" name="startDate" type="date" value={form.values.startDate ?? ""} onChange={(e) => form.set("startDate", e.target.value)} />
        </Field>
        <Field id="y-end" label={tc("endDate")} error={form.errors.endDate} required>
          <Input id="y-end" name="endDate" type="date" value={form.values.endDate ?? ""} onChange={(e) => form.set("endDate", e.target.value)} />
        </Field>
      </div>
    </FormDialog>
  );
}

function TermDialog({ year }: { year: AcademicYear }) {
  const t = useTranslations("academics");
  const tc = useTranslations("common");
  const form = useZodForm(termSchema, { academicYearId: year.id, sequence: year.terms.length + 1, name: "", startDate: year.startDate, endDate: year.endDate });
  const { run, pending } = useApiMutation([["years"]], form.setErrors);
  return (
    <FormDialog
      trigger={<Button size="xs" variant="outline"><Plus /> {t("addTerm")}</Button>}
      title={`${t("addTerm")} · ${year.name}`}
      pending={pending}
      onSubmit={() => {
        const data = form.validate();
        return data ? run("tenant/terms", "POST", data) : false;
      }}
    >
      <div className="grid gap-4 sm:grid-cols-[1fr_6rem]">
        <Field id="t-name" label={tc("name")} error={form.errors.name} required>
          <Input id="t-name" name="name" value={form.values.name ?? ""} onChange={(e) => form.set("name", e.target.value)} />
        </Field>
        <Field id="t-seq" label={t("sequence")} error={form.errors.sequence}>
          <Input id="t-seq" name="sequence" type="number" min={1} value={String(form.values.sequence ?? "")} onChange={(e) => form.set("sequence", Number(e.target.value))} />
        </Field>
      </div>
      <Field id="t-bn" label={tc("nameBn")}>
        <Input id="t-bn" lang="bn" value={form.values.nameBn ?? ""} onChange={(e) => form.set("nameBn", e.target.value)} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="t-start" label={tc("startDate")} error={form.errors.startDate} required>
          <Input id="t-start" name="startDate" type="date" min={year.startDate} max={year.endDate} value={form.values.startDate ?? ""} onChange={(e) => form.set("startDate", e.target.value)} />
        </Field>
        <Field id="t-end" label={tc("endDate")} error={form.errors.endDate} required>
          <Input id="t-end" name="endDate" type="date" min={year.startDate} max={year.endDate} value={form.values.endDate ?? ""} onChange={(e) => form.set("endDate", e.target.value)} />
        </Field>
      </div>
    </FormDialog>
  );
}
