"use client";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link2, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { ADMISSION_STATUS, GENDER, GUARDIAN_RELATIONSHIP } from "@shikkhadesk/shared";
import { Field, PageBody, PageHeader, toastError } from "@/components/app/page";
import { ServerTable, type Column } from "@/components/app/server-table";
import { FormDialog } from "@/components/app/simple-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useRouter } from "@/i18n/navigation";
import { api, ApiError, qs } from "@/lib/client/api";
import { localName, useClasses, useYears } from "@/lib/client/refs";
import { useCan, useInstitutionId, useSession } from "@/lib/client/session";
import { useUrlState } from "@/lib/client/url-state";
import { cn } from "@/lib/utils";

interface Row {
  id: string; number: string; status: string; source: string; fullName: string; fullNameBn: string | null; guardianName: string; guardianPhone: string; submittedAt: string;
  class: { name: string; nameBn: string | null }; academicYear: { name: string }; requiredDocs: number; verifiedDocs: number;
}

export const ADMISSION_TONE: Record<string, string> = {
  SUBMITTED: "border-violet-500/40 bg-violet-500/10 text-violet-800 dark:text-violet-300",
  SHORTLISTED: "border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-300",
  WAITLISTED: "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  OFFERED: "border-indigo-500/40 bg-indigo-500/10 text-indigo-800 dark:text-indigo-300",
  ACCEPTED: "border-teal-500/40 bg-teal-500/10 text-teal-800 dark:text-teal-300",
  ENROLLED: "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  REJECTED: "border-border bg-muted text-muted-foreground",
  WITHDRAWN: "border-border bg-muted text-muted-foreground",
};
export function AdmissionBadge({ status }: { status: string }) {
  const t = useTranslations("admissions.statuses");
  return <Badge variant="outline" className={cn("font-medium", ADMISSION_TONE[status])}>{t(status as "SUBMITTED")}</Badge>;
}

/** FR-034 – FR-036: application pipeline. */
export function Admissions() {
  const t = useTranslations("admissions");
  const tc = useTranslations("common");
  const lang = useLocale();
  const router = useRouter();
  const can = useCan();
  const { me } = useSession();
  const url = useUrlState({ status: "", q: "", page: "1" });
  const [search, setSearch] = useState(url.get("q"));
  const page = Number(url.get("page"));
  const query = { status: url.get("status") || undefined, q: url.get("q") || undefined, page, pageSize: 25 };
  const list = useQuery({ queryKey: ["admissions", query], placeholderData: keepPreviousData, queryFn: () => api<{ total: number; items: Row[]; counts: Record<string, number> }>(`tenant/admissions${qs(query)}`) });
  const counts = list.data?.counts ?? {};
  const copyApplyLink = () => {
    const link = `${window.location.origin}/${lang}/apply/${me!.activeTenant!.tenantSlug}`;
    void navigator.clipboard?.writeText(link).then(() => toast.success(t("copied")));
  };

  const columns: Column<Row>[] = [
    { key: "number", header: t("number"), cell: (r) => <span className="font-mono text-xs">{r.number}</span> },
    { key: "name", header: t("applicant"), cell: (r) => <span className="font-medium">{lang === "bn" && r.fullNameBn ? r.fullNameBn : r.fullName}</span> },
    { key: "class", header: t("class"), cell: (r) => `${localName(lang, r.class)} · ${r.academicYear.name}` },
    { key: "guardian", header: t("guardian"), cell: (r) => <span>{r.guardianName} <span className="num text-xs text-muted-foreground">{r.guardianPhone}</span></span>, hideBelow: "lg" },
    { key: "docs", header: t("checklist"), cell: (r) => <span className={cn("num text-xs", r.verifiedDocs === r.requiredDocs ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground")}>{r.verifiedDocs}/{r.requiredDocs}</span> },
    { key: "source", header: t("source"), cell: (r) => t(`sources.${r.source}` as "sources.ONLINE"), hideBelow: "lg" },
    { key: "status", header: tc("status"), cell: (r) => <AdmissionBadge status={r.status} /> },
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        actions={
          <>
            {me?.activeTenant && (
              <Button variant="outline" size="sm" onClick={copyApplyLink}>
                <Link2 /> {t("onlineLink")}
              </Button>
            )}
            {can("admission.manage") && <NewApplicationDialog />}
          </>
        }
      />
      <PageBody>
        <div className="flex flex-wrap items-center gap-2">
          <Tabs value={url.get("status") || "ALL"} onValueChange={(v) => url.set({ status: v === "ALL" ? "" : v })}>
            <TabsList className="h-auto flex-wrap">
              <TabsTrigger value="ALL">{tc("all")}</TabsTrigger>
              {ADMISSION_STATUS.map((s) => (
                <TabsTrigger key={s} value={s}>{t(`statuses.${s}`)} {counts[s] ? <span className="num ml-1 text-xs text-muted-foreground">{counts[s]}</span> : null}</TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <form className="ml-auto" onSubmit={(e) => (e.preventDefault(), url.set({ q: search }))}>
            <Input type="search" className="w-64" placeholder={`${tc("search")}…`} aria-label={tc("search")} value={search} onChange={(e) => setSearch(e.target.value)} onBlur={() => url.set({ q: search })} />
          </form>
        </div>
        <div className="overflow-hidden rounded-xl border bg-card">
          <ServerTable
            columns={columns} rows={list.data?.items} rowKey={(r) => r.id} total={list.data?.total ?? 0} page={page} pageSize={25}
            onPage={(p) => url.set({ page: String(p) }, false)} loading={list.isFetching} error={list.error} onRetry={() => list.refetch()}
            onRowClick={(r) => router.push(`/admissions/${r.id}`)} empty={t("none")}
            renderCard={(r) => (
              <div className="space-y-1">
                <div className="flex items-center gap-2"><span className="font-medium">{r.fullName}</span><span className="ml-auto"><AdmissionBadge status={r.status} /></span></div>
                <p className="text-xs text-muted-foreground">{r.number} · {localName(lang, r.class)} · {r.verifiedDocs}/{r.requiredDocs}</p>
              </div>
            )}
          />
        </div>
      </PageBody>
    </>
  );
}

export function ApplicationFields({ v, setV, errors, classes, years, campuses }: {
  v: Record<string, string>; setV: (patch: Record<string, string>) => void; errors: Record<string, string>;
  classes: { id: string; name: string; nameBn: string | null }[]; years: { id: string; name: string }[]; campuses?: { id: string; name: string }[];
}) {
  const t = useTranslations("admissions");
  const ts = useTranslations("students");
  const lang = useLocale();
  const text = (k: string, label: string, extra: React.ComponentProps<"input"> = {}) => (
    <Field id={`ap-${k}`} label={label} error={errors[k]} required={!!extra.required}>
      <Input id={`ap-${k}`} value={v[k] ?? ""} onChange={(e) => setV({ [k]: e.target.value })} {...extra} required={undefined} />
    </Field>
  );
  const sel = (k: string, label: string, opts: { value: string; label: string }[]) => (
    <Field id={`ap-${k}`} label={label} error={errors[k]} required>
      <Select value={v[k] ?? ""} onValueChange={(x) => setV({ [k]: x })}>
        <SelectTrigger id={`ap-${k}`} className="w-full"><SelectValue placeholder="—" /></SelectTrigger>
        <SelectContent>{opts.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
      </Select>
    </Field>
  );
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {sel("academicYearId", t("year"), years.map((y) => ({ value: y.id, label: y.name })))}
      {sel("classId", t("class"), classes.map((c) => ({ value: c.id, label: localName(lang, c) })))}
      {campuses && campuses.length > 1 && sel("campusId", t("campus"), campuses.map((c) => ({ value: c.id, label: c.name })))}
      {text("fullName", ts("fullName"), { required: true, autoComplete: "off" })}
      {text("fullNameBn", ts("fullNameBn"), { lang: "bn" })}
      {text("dateOfBirth", t("dob"), { type: "date", required: true })}
      {sel("gender", t("gender"), GENDER.map((g) => ({ value: g, label: ts(`genders.${g}`) })))}
      {text("birthRegNo", t("birthReg"), { inputMode: "numeric", maxLength: 17 })}
      {text("previousSchool", t("previousSchool"))}
      {text("previousResult", t("previousResult"))}
      {text("address", t("address"))}
      {text("guardianName", t("guardianName"), { required: true })}
      {text("guardianPhone", t("guardianPhone"), { inputMode: "tel", required: true, placeholder: "01XXXXXXXXX" })}
      {sel("guardianRelationship", t("relationship"), GUARDIAN_RELATIONSHIP.map((g) => ({ value: g, label: ts(`relationships.${g}`) })))}
      {text("guardianEmail", t("guardianEmail"), { type: "email" })}
    </div>
  );
}

export const cleanApplication = (v: Record<string, string>) =>
  Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x === "" ? null : x]).filter(([k, x]) => !(x === null && ["campusId", "guardianEmail"].includes(k as string))));

function NewApplicationDialog() {
  const t = useTranslations("admissions");
  const router = useRouter();
  const { institution } = useInstitutionId();
  const years = useYears();
  const classes = useClasses();
  const current = years.data?.find((y) => y.isCurrent);
  const [v, setVState] = useState<Record<string, string>>({ guardianRelationship: "FATHER", gender: "FEMALE" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const submit = async () => {
    setPending(true);
    try {
      const r = await api<{ id: string }>("tenant/admissions", { method: "POST", body: { institutionId: institution!.id, academicYearId: current?.id, ...cleanApplication(v) } });
      router.push(`/admissions/${r.id}`);
      return true;
    } catch (e) {
      if (e instanceof ApiError) setErrors(e.fieldErrors());
      toastError(e);
      return false;
    } finally {
      setPending(false);
    }
  };
  return (
    <FormDialog wide trigger={<Button size="sm"><Plus /> {t("new")}</Button>} title={t("new")} onSubmit={submit} pending={pending}>
      <ApplicationFields
        v={{ academicYearId: current?.id ?? "", ...v }} setV={(p) => setVState({ ...v, ...p })} errors={errors}
        classes={classes.data ?? []} years={years.data ?? []} campuses={institution?.campuses}
      />
    </FormDialog>
  );
}
