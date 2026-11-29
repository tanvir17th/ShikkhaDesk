"use client";

import { Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { SUBJECT_TYPE, subjectSchema } from "@shikkhadesk/shared";
import { ErrorBlock, Field, LoadingBlock, PageBody, PageHeader } from "@/components/app/page";
import { FormDialog } from "@/components/app/simple-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useZodForm } from "@/lib/client/form";
import { useApiMutation } from "@/lib/client/mutate";
import { useSubjects } from "@/lib/client/refs";
import { useCan, useInstitutionId } from "@/lib/client/session";

export default function SubjectsPage() {
  const t = useTranslations("academics");
  const tc = useTranslations("common");
  const lang = useLocale();
  const can = useCan();
  const subjects = useSubjects();
  return (
    <>
      <PageHeader title={t("subjectsTitle")} actions={can("academic.manage") && <SubjectDialog />} />
      <PageBody>
        <div className="overflow-hidden rounded-xl border bg-card">
          {subjects.isLoading ? (
            <LoadingBlock />
          ) : subjects.error ? (
            <ErrorBlock error={subjects.error} onRetry={() => subjects.refetch()} />
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-surface-muted text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 text-left font-semibold">{tc("code")}</th>
                  <th className="px-4 py-2 text-left font-semibold">{tc("name")}</th>
                  <th className="px-4 py-2 text-left font-semibold">{t("subjectType")}</th>
                  <th className="px-4 py-2 text-right font-semibold">{t("usedIn")}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {subjects.data?.map((s) => (
                  <tr key={s.id} className="h-10">
                    <td className="px-4 font-mono text-xs">{s.code}</td>
                    <td className="px-4">
                      {lang === "bn" && s.nameBn ? s.nameBn : s.name}
                      {lang !== "bn" && s.nameBn && <span lang="bn" className="ml-2 text-xs text-muted-foreground">{s.nameBn}</span>}
                    </td>
                    <td className="px-4"><Badge variant="muted">{t(`subjectTypes.${s.type as "COMPULSORY"}`)}</Badge></td>
                    <td className="px-4 num">{s._count?.classes ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </PageBody>
    </>
  );
}

function SubjectDialog() {
  const t = useTranslations("academics");
  const tc = useTranslations("common");
  const { institution } = useInstitutionId();
  const form = useZodForm(subjectSchema.omit({ institutionId: true }), { type: "COMPULSORY", isActive: true });
  const { run, pending } = useApiMutation([["subjects"]], form.setErrors);
  return (
    <FormDialog
      trigger={<Button><Plus /> {t("addSubject")}</Button>}
      title={t("addSubject")}
      pending={pending}
      onSubmit={() => {
        const d = form.validate();
        return d ? run("tenant/subjects", "POST", { ...d, institutionId: institution!.id }) : false;
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="sj-code" label={tc("code")} error={form.errors.code} required>
          <Input id="sj-code" name="code" value={form.values.code ?? ""} onChange={(e) => form.set("code", e.target.value)} />
        </Field>
        <Field id="sj-type" label={t("subjectType")}>
          <Select value={form.values.type} onValueChange={(v) => form.set("type", v as "COMPULSORY")}>
            <SelectTrigger id="sj-type" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{SUBJECT_TYPE.map((x) => <SelectItem key={x} value={x}>{t(`subjectTypes.${x}`)}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        <Field id="sj-name" label={tc("name")} error={form.errors.name} required>
          <Input id="sj-name" name="name" value={form.values.name ?? ""} onChange={(e) => form.set("name", e.target.value)} />
        </Field>
        <Field id="sj-bn" label={tc("nameBn")}>
          <Input id="sj-bn" lang="bn" value={form.values.nameBn ?? ""} onChange={(e) => form.set("nameBn", e.target.value)} />
        </Field>
      </div>
    </FormDialog>
  );
}
