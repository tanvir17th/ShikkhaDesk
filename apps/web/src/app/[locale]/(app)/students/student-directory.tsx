"use client";

import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Plus, Search, Upload } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { STUDENT_STATUS } from "@shikkhadesk/shared";
import { StudentStatusBadge } from "@/components/app/badges";
import { PageBody, PageHeader } from "@/components/app/page";
import { ServerTable, type Column } from "@/components/app/server-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Link, useRouter } from "@/i18n/navigation";
import { api, qs } from "@/lib/client/api";
import { localName, useClasses, useYears } from "@/lib/client/refs";
import { useCan, useSession } from "@/lib/client/session";
import type { Paginated, StudentListItem } from "@/lib/client/types";
import { useUrlState } from "@/lib/client/url-state";

const DEFAULTS = { q: "", year: "", class: "", section: "", status: "", page: "1", size: "25" };
const ANY = "__all";

/** FR-033: server-side paginated, searchable, filterable directory. Scope is enforced by the API. */
export function StudentDirectory() {
  const t = useTranslations("students");
  const tc = useTranslations("common");
  const ta = useTranslations("academics");
  const lang = useLocale();
  const can = useCan();
  const router = useRouter();
  const url = useUrlState(DEFAULTS);
  const years = useYears();
  const { me } = useSession();
  const allClasses = useClasses();
  // Teachers filter only among the sections they teach (the API enforces the same limit).
  const classes = useMemo(() => {
    if (!me?.teaching.only) return allClasses;
    const mine = new Set(me.teaching.assignments.map((a) => a.sectionId));
    return { error: allClasses.error, data: allClasses.data?.map((c) => ({ ...c, sections: c.sections.filter((x) => mine.has(x.id)) })).filter((c) => c.sections.length) };
  }, [allClasses, me]);
  const [search, setSearch] = useState(url.get("q"));

  // Debounce typing → URL (and therefore the query).
  useEffect(() => {
    const id = setTimeout(() => search !== url.get("q") && url.set({ q: search }), 300);
    return () => clearTimeout(id);
  }, [search]); // eslint-disable-line react-hooks/exhaustive-deps

  const yearId = url.get("year") || years.data?.find((y) => y.isCurrent)?.id || "";
  const classId = url.get("class");
  const sections = useMemo(() => classes.data?.find((c) => c.id === classId)?.sections ?? [], [classes.data, classId]);
  const page = Number(url.get("page"));
  const pageSize = Number(url.get("size"));
  const params = { q: url.get("q"), academicYearId: yearId, classId, sectionId: url.get("section"), status: url.get("status"), page, pageSize };

  const list = useQuery({
    queryKey: ["students", params],
    enabled: !!yearId,
    queryFn: ({ signal }) => api<Paginated<StudentListItem>>(`tenant/students${qs(params)}`, { signal }),
    placeholderData: keepPreviousData,
  });

  const columns: Column<StudentListItem>[] = [
    {
      key: "name",
      header: t("fullName"),
      cell: (s) => (
        <div className="leading-tight">
          <span className="font-medium">{lang === "bn" && s.fullNameBn ? s.fullNameBn : s.fullName}</span>
          <span className="block font-mono text-[11px] text-muted-foreground">{s.studentNo}</span>
        </div>
      ),
    },
    {
      key: "class",
      header: `${t("class")} · ${t("section")}`,
      cell: (s) => (s.enrollment ? `${localName(lang, s.enrollment.class)} · ${localName(lang, s.enrollment.section)}` : <span className="text-muted-foreground">{t("noEnrollment")}</span>),
    },
    { key: "roll", header: t("roll"), numeric: true, cell: (s) => s.enrollment?.rollNo ?? "—" },
    { key: "campus", header: ta("campus"), hideBelow: "lg", cell: (s) => s.enrollment?.section.campus.name ?? "—" },
    {
      key: "guardian",
      header: t("primaryGuardian"),
      hideBelow: "lg",
      cell: (s) =>
        s.primaryGuardian ? (
          <div className="leading-tight">
            {s.primaryGuardian.fullName}
            <span className="block font-mono text-[11px] text-muted-foreground">{s.primaryGuardian.phone}</span>
          </div>
        ) : (
          "—"
        ),
    },
    { key: "status", header: tc("status"), cell: (s) => <StudentStatusBadge status={s.status} /> },
  ];

  return (
    <>
      <PageHeader
        title={t(me?.teaching.only ? "myTitle" : "title")}
        description={me?.teaching.only ? t("myHint") : undefined}
        actions={
          can("student.manage") && (
            <>
              <Button variant="outline" asChild>
                <Link href="/students/import">
                  <Upload /> {t("import")}
                </Link>
              </Button>
              <Button asChild>
                <Link href="/students/new">
                  <Plus /> {t("add")}
                </Link>
              </Button>
            </>
          )
        }
      />
      <PageBody>
        <div className="overflow-hidden rounded-xl border bg-card">
          <div className="flex flex-wrap items-center gap-2 border-b p-3">
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("searchPlaceholder")} aria-label={tc("search")} className="h-9 pl-8" />
            </div>
            <Select value={yearId} onValueChange={(v) => url.set({ year: v, class: null, section: null })}>
              <SelectTrigger className="h-9 w-32" aria-label={t("year")}>
                <SelectValue placeholder={t("year")} />
              </SelectTrigger>
              <SelectContent>
                {years.data?.map((y) => (
                  <SelectItem key={y.id} value={y.id}>
                    {y.name} {y.isCurrent && "●"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={classId || ANY} onValueChange={(v) => url.set({ class: v === ANY ? null : v, section: null })}>
              <SelectTrigger className="h-9 w-44" aria-label={t("class")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>{t("allClasses")}</SelectItem>
                {classes.data?.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {localName(lang, c)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={url.get("section") || ANY} onValueChange={(v) => url.set({ section: v === ANY ? null : v })} disabled={!classId}>
              <SelectTrigger className="h-9 w-32" aria-label={t("section")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>{t("allSections")}</SelectItem>
                {sections.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name} · {s.campus.code}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={url.get("status") || ANY} onValueChange={(v) => url.set({ status: v === ANY ? null : v })}>
              <SelectTrigger className="h-9 w-40" aria-label={tc("status")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>{t("allStatuses")}</SelectItem>
                {STUDENT_STATUS.map((s) => (
                  <SelectItem key={s} value={s}>
                    {t(`statuses.${s}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <ServerTable
            columns={columns}
            rows={list.data?.items}
            rowKey={(s) => s.id}
            total={list.data?.total ?? 0}
            page={page}
            pageSize={pageSize}
            onPage={(p) => url.set({ page: String(p) }, false)}
            onPageSize={(n) => url.set({ size: String(n) })}
            loading={list.isFetching || years.isLoading}
            error={list.error ?? years.error ?? classes.error}
            onRetry={() => { void list.refetch(); void years.refetch(); }}
            onRowClick={(s) => router.push(`/students/${s.id}`)}
            renderCard={(s) => (
              <div className="space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-medium">{lang === "bn" && s.fullNameBn ? s.fullNameBn : s.fullName}</p>
                  <StudentStatusBadge status={s.status} />
                </div>
                <p className="text-xs text-muted-foreground">
                  <span className="font-mono">{s.studentNo}</span>
                  {s.enrollment && ` · ${localName(lang, s.enrollment.class)} ${localName(lang, s.enrollment.section)} · ${t("roll")} ${s.enrollment.rollNo ?? "—"}`}
                </p>
                {s.primaryGuardian && <p className="text-xs">{s.primaryGuardian.fullName} · {s.primaryGuardian.phone}</p>}
              </div>
            )}
          />
        </div>
      </PageBody>
    </>
  );
}
