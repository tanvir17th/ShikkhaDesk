"use client";

import { useState } from "react";
import { BookOpen, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { CLASS_LEVEL, classSchema, sectionSchema, STREAM } from "@shikkhadesk/shared";
import { ErrorBlock, Field, LoadingBlock, PageBody, PageHeader } from "@/components/app/page";
import { FormDialog } from "@/components/app/simple-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useZodForm } from "@/lib/client/form";
import { useApiMutation } from "@/lib/client/mutate";
import { localName, useClasses, useSubjects } from "@/lib/client/refs";
import { useCan, useInstitutionId } from "@/lib/client/session";
import type { SchoolClass } from "@/lib/client/types";

/** FR-021/024 + FR-042: configurable classes (incl. HSC groups), sections per campus, subject mapping. */
export default function ClassesPage() {
  const t = useTranslations("academics");
  const lang = useLocale();
  const can = useCan();
  const classes = useClasses();
  const manage = can("academic.manage");
  return (
    <>
      <PageHeader title={t("classesTitle")} actions={manage && <ClassDialog />} />
      <PageBody>
        {classes.isLoading ? (
          <LoadingBlock />
        ) : classes.error ? (
          <ErrorBlock error={classes.error} onRetry={() => classes.refetch()} />
        ) : (
          <div className="overflow-hidden rounded-xl border bg-card">
            <ul className="divide-y">
              {classes.data?.map((c) => (
                <li key={c.id} className="grid gap-3 px-4 py-4 lg:grid-cols-[16rem_1fr_auto] lg:items-start">
                  <div className="space-y-1">
                    <p className="font-semibold">{localName(lang, c)}</p>
                    <p className="flex flex-wrap gap-1">
                      <Badge variant="outline" className="font-mono">{c.code}</Badge>
                      <Badge variant="muted">{t(`levels.${c.level as "SECONDARY"}`)}</Badge>
                      {c.stream !== "GENERAL" && <Badge variant="info">{t(`streams.${c.stream as "SCIENCE"}`)}</Badge>}
                      {!c.isActive && <Badge variant="warning">Inactive</Badge>}
                    </p>
                  </div>
                  <div className="space-y-2 text-sm">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="w-20 text-xs text-muted-foreground">{t("sections")}</span>
                      {c.sections.map((s) => (
                        <Badge key={s.id} variant="secondary" className="h-6">
                          {s.name} · {s.campus.code}
                          {s.capacity && <span className="opacity-70"> · {s.capacity}</span>}
                        </Badge>
                      ))}
                      {manage && <SectionDialog klass={c} />}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="w-20 text-xs text-muted-foreground">{t("subjects")}</span>
                      {c.subjects.map((s) => (
                        <Badge key={s.id} variant={s.isOptional ? "outline" : "muted"} className="h-6">
                          {s.subject.code}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  {manage && <SubjectsDialog klass={c} />}
                </li>
              ))}
            </ul>
          </div>
        )}
      </PageBody>
    </>
  );
}

function ClassDialog() {
  const t = useTranslations("academics");
  const tc = useTranslations("common");
  const { institution } = useInstitutionId();
  const form = useZodForm(classSchema.omit({ institutionId: true }), { level: "SECONDARY", stream: "GENERAL", sortOrder: 0, isActive: true });
  const { run, pending } = useApiMutation([["classes"]], form.setErrors);
  return (
    <FormDialog
      trigger={<Button><Plus /> {t("addClass")}</Button>}
      title={t("addClass")}
      pending={pending}
      onSubmit={() => {
        const d = form.validate();
        return d ? run("tenant/classes", "POST", { ...d, institutionId: institution!.id }) : false;
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="c-code" label={tc("code")} error={form.errors.code} required hint="C9, XI-SCI">
          <Input id="c-code" name="code" value={form.values.code ?? ""} onChange={(e) => form.set("code", e.target.value)} />
        </Field>
        <Field id="c-sort" label={t("sortOrder")}>
          <Input id="c-sort" type="number" value={String(form.values.sortOrder ?? 0)} onChange={(e) => form.set("sortOrder", Number(e.target.value))} />
        </Field>
        <Field id="c-name" label={tc("name")} error={form.errors.name} required>
          <Input id="c-name" name="name" value={form.values.name ?? ""} onChange={(e) => form.set("name", e.target.value)} />
        </Field>
        <Field id="c-bn" label={tc("nameBn")}>
          <Input id="c-bn" lang="bn" value={form.values.nameBn ?? ""} onChange={(e) => form.set("nameBn", e.target.value)} />
        </Field>
        <Field id="c-level" label={t("level")} required>
          <Select value={form.values.level} onValueChange={(v) => form.set("level", v as "SECONDARY")}>
            <SelectTrigger id="c-level" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{CLASS_LEVEL.map((l) => <SelectItem key={l} value={l}>{t(`levels.${l}`)}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        <Field id="c-stream" label={t("stream")}>
          <Select value={form.values.stream} onValueChange={(v) => form.set("stream", v as "GENERAL")}>
            <SelectTrigger id="c-stream" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{STREAM.map((s) => <SelectItem key={s} value={s}>{t(`streams.${s}`)}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
      </div>
    </FormDialog>
  );
}

function SectionDialog({ klass }: { klass: SchoolClass }) {
  const t = useTranslations("academics");
  const tc = useTranslations("common");
  const lang = useLocale();
  const { institution } = useInstitutionId();
  const form = useZodForm(sectionSchema, { classId: klass.id, campusId: institution?.campuses[0]?.id, name: "", capacity: 45, isActive: true });
  const { run, pending } = useApiMutation([["classes"]], form.setErrors);
  return (
    <FormDialog
      trigger={<Button size="xs" variant="ghost" aria-label={t("addSection")}><Plus /></Button>}
      title={`${t("addSection")} · ${localName(lang, klass)}`}
      pending={pending}
      onSubmit={() => {
        const d = form.validate();
        return d ? run("tenant/sections", "POST", d) : false;
      }}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="s-name" label={tc("name")} error={form.errors.name} required>
          <Input id="s-name" name="name" value={form.values.name ?? ""} onChange={(e) => form.set("name", e.target.value)} />
        </Field>
        <Field id="s-cap" label={t("capacity")} error={form.errors.capacity}>
          <Input id="s-cap" type="number" min={1} value={String(form.values.capacity ?? "")} onChange={(e) => form.set("capacity", e.target.value ? Number(e.target.value) : null)} />
        </Field>
        <Field id="s-campus" label={t("campus")} required>
          <Select value={form.values.campusId ?? ""} onValueChange={(v) => form.set("campusId", v)}>
            <SelectTrigger id="s-campus" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{institution?.campuses.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
      </div>
    </FormDialog>
  );
}

function SubjectsDialog({ klass }: { klass: SchoolClass }) {
  const t = useTranslations("academics");
  const lang = useLocale();
  const subjects = useSubjects();
  const [selected, setSelected] = useState<Map<string, boolean>>(() => new Map(klass.subjects.map((s) => [s.subject.id, s.isOptional])));
  const { run, pending } = useApiMutation([["classes"], ["subjects"]]);
  return (
    <FormDialog
      wide
      trigger={<Button size="sm" variant="outline"><BookOpen /> {t("editSubjects")}</Button>}
      title={`${t("editSubjects")} · ${localName(lang, klass)}`}
      pending={pending}
      onSubmit={() =>
        run(`tenant/classes/${klass.id}/subjects`, "PUT", {
          subjects: [...selected].map(([subjectId, isOptional], i) => ({ subjectId, isOptional, sortOrder: i })),
        })
      }
    >
      <ul className="grid max-h-[60vh] gap-1 overflow-y-auto sm:grid-cols-2">
        {subjects.data?.filter((s) => s.isActive).map((s) => {
          const on = selected.has(s.id);
          return (
            <li key={s.id} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
              <Checkbox
                id={`sub-${s.id}`}
                checked={on}
                onCheckedChange={(v) => setSelected((m) => { const n = new Map(m); if (v) n.set(s.id, false); else n.delete(s.id); return n; })}
              />
              <label htmlFor={`sub-${s.id}`} className="flex-1 cursor-pointer">
                <span className="font-mono text-xs text-muted-foreground">{s.code}</span> {localName(lang, s)}
              </label>
              {on && (
                <label className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Checkbox checked={selected.get(s.id)} onCheckedChange={(v) => setSelected((m) => new Map(m).set(s.id, !!v))} /> {t("optionalSubject")}
                </label>
              )}
            </li>
          );
        })}
      </ul>
    </FormDialog>
  );
}
