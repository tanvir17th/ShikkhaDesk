"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Clock, Download, FileDown, Loader2, Play, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { parseMoneyToMinor, REPORTS, SYNC_EXPORT_MAX_ROWS, type ReportKey } from "@shikkhadesk/shared";
import { EmptyBlock, ErrorBlock, Field, LoadingBlock, PageBody, PageHeader, toastError } from "@/components/app/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, downloadFile, qs, saveUrl } from "@/lib/client/api";
import { StudentPicker, useMoney } from "@/lib/client/finance";
import { localName, useClasses, useYears } from "@/lib/client/refs";
import { useCan, useSession } from "@/lib/client/session";
import { useToday } from "@/lib/client/today";
import type { ExamListItem } from "@/lib/client/types";
import { useUrlState } from "@/lib/client/url-state";
import { cn } from "@/lib/utils";

type ColumnType = "text" | "money" | "date" | "number" | "percent" | "decimal";
interface ReportResult {
  key: ReportKey; title: string; titleBn: string;
  columns: { key: string; label: string; labelBn: string; type: ColumnType }[];
  rows: Record<string, string | number | null>[];
  totals: Record<string, string | number | null> | null;
  meta: Record<string, unknown> & { student?: { fullName: string; fullNameBn: string | null; studentNo: string }; exam?: string; class?: string; from?: string; to?: string };
}

const NEEDS: Record<ReportKey, "finance.read" | "exam.read"> = {
  "student-ledger": "finance.read", "outstanding-dues": "finance.read", "daily-collection": "finance.read", "exam-tabulation": "exam.read",
};
const FILTER_KEYS = ["studentId", "academicYearId", "classId", "sectionId", "examClassId", "from", "to", "minDue"] as const;
const URL_DEFAULTS = { report: "outstanding-dues", run: "", studentId: "", academicYearId: "", classId: "", sectionId: "", examClassId: "", from: "", to: "", minDue: "", examYear: "" };
type UrlKey = keyof typeof URL_DEFAULTS;
/** Free-text columns may wrap; identifiers, codes and phone numbers never do. */
const WRAP = new Set(["name", "description", "class"]);

interface ExportJob {
  id: string; report: ReportKey; format: "csv" | "pdf"; status: "QUEUED" | "RUNNING" | "READY" | "FAILED";
  rowCount: number | null; fileName: string | null; sizeBytes: number | null; error: string | null;
  createdAt: string; completedAt: string | null; availableUntil: string | null; expired: boolean;
}

/**
 * FR-080 – FR-083: filterable reports with audited exports. Small results download straight
 * away as server-rendered CSV / PDF; large ones (or on request) are built by a background job
 * into private storage and offered as a short-lived link (NFR-023).
 */
export function Reports() {
  const t = useTranslations("reports");
  const lang = useLocale();
  const can = useCan();
  const { me } = useSession();
  const today = useToday();
  const { money, fmt } = useMoney();
  const url = useUrlState<UrlKey>(URL_DEFAULTS);
  const available = REPORTS.filter((r) => can(NEEDS[r]));
  const report = (available.includes(url.get("report") as ReportKey) ? url.get("report") : available[0]) as ReportKey | undefined;
  const filters = {
    studentId: url.get("studentId") || undefined,
    academicYearId: url.get("academicYearId") || undefined,
    classId: url.get("classId") || undefined,
    sectionId: url.get("sectionId") || undefined,
    examClassId: url.get("examClassId") || undefined,
    from: url.get("from") || undefined,
    to: url.get("to") || undefined,
    minDueMinor: url.get("minDue") ? (parseMoneyToMinor(url.get("minDue"))?.toString() ?? undefined) : undefined,
  };
  const ready =
    !!report && url.get("run") === "1" &&
    (report !== "student-ledger" || !!filters.studentId) && (report !== "exam-tabulation" || !!filters.examClassId);
  const q = useQuery({
    queryKey: ["report", report, filters],
    enabled: ready,
    queryFn: () => api<ReportResult>(`tenant/reports/${report}${qs(filters)}`),
  });

  const cell = (type: ColumnType, v: string | number | null | undefined) => {
    if (v == null || v === "") return "";
    switch (type) {
      case "money": return money(String(v));
      case "number": return fmt.number(Number(v), "data");
      case "decimal": return typeof v === "number" ? fmt.number(v, "data", { maximumFractionDigits: 2 }) : String(v);
      case "percent": return `${fmt.number(Number(v), "data", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
      default: return String(v);
    }
  };
  const label = (c: { label: string; labelBn: string }) => (lang === "bn" ? c.labelBn : c.label);

  const qc = useQueryClient();
  const [busy, setBusy] = useState<"csv" | "pdf" | null>(null);
  const queueExport = async (format: "csv" | "pdf") => {
    if (!report) return;
    try {
      await api("tenant/exports", { method: "POST", body: { report, format, lang: lang === "bn" ? "bn" : "en", filters } });
      toast.success(t("queued"), { description: t("queuedHint") });
      void qc.invalidateQueries({ queryKey: ["exports"] });
    } catch (e) {
      toastError(e);
    }
  };
  const exportFile = async (format: "csv" | "pdf") => {
    if (!q.data || !report) return;
    // Big results never stream through the browser request: hand them to the queue.
    if (q.data.rows.length > SYNC_EXPORT_MAX_ROWS) return queueExport(format);
    setBusy(format);
    try {
      await downloadFile(`tenant/reports/${report}/export.${format}${qs({ ...filters, ...(format === "pdf" ? { lang: lang === "bn" ? "bn" : "en" } : {}) })}`, `${report}.${format}`);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(null);
    }
  };

  if (!report) return <PageBody><EmptyBlock /></PageBody>;

  return (
    <>
      <div className="print:hidden">
        <PageHeader title={t("title")} description={t("auditHint")} />
      </div>
      <PageBody>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4 print:hidden" role="tablist">
          {available.map((r) => (
            <button
              key={r}
              role="tab"
              aria-selected={r === report}
              onClick={() => url.set(Object.fromEntries([["report", r], ["run", null], ...FILTER_KEYS.map((k) => [k, null])]))}
              className={cn("rounded-xl border bg-card p-3 text-left transition-colors hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none", r === report && "border-primary ring-1 ring-primary")}
            >
              <p className="text-sm font-semibold">{t(`names.${r}`)}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{t(`descriptions.${r}`)}</p>
            </button>
          ))}
        </div>

        <form
          className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4 print:hidden"
          onSubmit={(e) => {
            e.preventDefault();
            url.set({ run: "1" });
            if (url.get("run") === "1") void q.refetch();
          }}
        >
          <Filters report={report} url={url} />
          <div className="ml-auto flex gap-2">
            <Button type="submit"><Play /> {t("run")}</Button>
            {can("report.export") && (
              <>
                <Button type="button" variant="outline" disabled={!q.data || !!busy} onClick={() => void exportFile("csv")}>
                  {busy === "csv" ? <Loader2 className="animate-spin" /> : <Download />} {t("csv")}
                </Button>
                <Button type="button" variant="outline" disabled={!q.data || !!busy} onClick={() => void exportFile("pdf")}>
                  {busy === "pdf" ? <Loader2 className="animate-spin" /> : <FileDown />} {t("pdf")}
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" variant="ghost" disabled={!ready}><Clock /> {t("background")} <ChevronDown /></Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => void queueExport("csv")}>{t("backgroundCsv")}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void queueExport("pdf")}>{t("backgroundPdf")}</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            )}
          </div>
        </form>

        {can("report.export") && <ExportsPanel />}

        {!ready ? (
          <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground print:hidden">{t("chooseFilters")}</p>
        ) : q.isLoading ? (
          <LoadingBlock rows={10} />
        ) : q.error || !q.data ? (
          <ErrorBlock error={q.error} onRetry={() => q.refetch()} />
        ) : (
          <article className="light overflow-hidden rounded-xl border bg-card text-foreground print:rounded-none print:border-0">
            <header className="border-b px-4 py-3">
              <h2 className="font-semibold">{lang === "bn" ? q.data.titleBn : q.data.title}</h2>
              <p className="text-xs text-muted-foreground">
                {[
                  q.data.meta.student && `${lang === "bn" && q.data.meta.student.fullNameBn ? q.data.meta.student.fullNameBn : q.data.meta.student.fullName} (${q.data.meta.student.studentNo})`,
                  q.data.meta.exam && `${q.data.meta.exam} · ${q.data.meta.class}`,
                  q.data.meta.from && `${q.data.meta.from} → ${q.data.meta.to}`,
                  t("rows", { count: q.data.rows.length }),
                  t("generated", { date: today, name: me?.user.fullName ?? "" }),
                ].filter(Boolean).join(" · ")}
              </p>
            </header>
            {!q.data.rows.length ? (
              <EmptyBlock />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm" data-density="compact">
                  <thead className="bg-surface-muted text-xs text-muted-foreground">
                    <tr>
                      {q.data.columns.map((c) => (
                        <th key={c.key} scope="col" className={cn("px-3 py-2 font-semibold whitespace-nowrap", c.type === "text" || c.type === "date" ? "text-left" : "text-right")}>{label(c)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {q.data.rows.map((r, i) => (
                      <tr key={i} className="hover:bg-muted/40">
                        {q.data!.columns.map((c) => (
                          <td key={c.key} className={cn("px-3 py-1.5", c.type === "text" || c.type === "date" ? "" : "num text-right whitespace-nowrap", c.type === "date" && "num whitespace-nowrap", c.type === "text" && !WRAP.has(c.key) && "whitespace-nowrap")}>
                            {cell(c.type, r[c.key])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                  {q.data.totals && (
                    <tfoot className="border-t-2 font-semibold">
                      <tr>
                        {q.data.columns.map((c, i) => (
                          <td key={c.key} className={cn("px-3 py-2", c.type === "text" || c.type === "date" ? "" : "num text-right whitespace-nowrap")}>
                            {i === 0 ? t("totals") : cell(c.type, q.data!.totals![c.key])}
                          </td>
                        ))}
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            )}
          </article>
        )}
      </PageBody>
    </>
  );
}

/** The requester's recent background exports (only they can see them — enforced by RLS). */
function ExportsPanel() {
  const t = useTranslations("reports");
  const { fmt } = useMoney();
  const q = useQuery({
    queryKey: ["exports"],
    queryFn: () => api<ExportJob[]>("tenant/exports"),
    refetchInterval: (query) => (query.state.data?.some((j) => j.status === "QUEUED" || j.status === "RUNNING") ? 2_000 : false),
  });
  const [opening, setOpening] = useState<string | null>(null);
  if (!q.data?.length) return null;
  const open = async (j: ExportJob) => {
    setOpening(j.id);
    try {
      const r = await api<{ url: string; fileName: string }>(`tenant/exports/${j.id}/download`, { method: "POST" });
      saveUrl(r.url, r.fileName);
    } catch (e) {
      toastError(e);
    } finally {
      setOpening(null);
    }
  };
  const tone = { QUEUED: "muted", RUNNING: "info", READY: "success", FAILED: "destructive" } as const;
  return (
    <section aria-labelledby="exports-title" className="rounded-xl border bg-card print:hidden">
      <h2 id="exports-title" className="border-b px-4 py-2.5 text-sm font-semibold">{t("exportsTitle")}</h2>
      <ul className="divide-y" aria-live="polite">
        {q.data.slice(0, 5).map((j) => (
          <li key={j.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm">
            <span className="min-w-0 flex-1">
              <span className="font-medium">{t(`names.${j.report}`)}</span> <span className="font-mono text-xs uppercase text-muted-foreground">{j.format}</span>
              <span className="block text-xs text-muted-foreground">
                {fmt.date(new Date(j.createdAt), "text", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                {j.rowCount != null && ` · ${t("rows", { count: j.rowCount })}`}
                {j.error && ` · ${j.error}`}
              </span>
            </span>
            <Badge variant={j.expired ? "muted" : tone[j.status]}>
              {(j.status === "QUEUED" || j.status === "RUNNING") && <Loader2 className="animate-spin" />}
              {j.expired ? t("status.EXPIRED") : t(`status.${j.status}`)}
            </Badge>
            {j.status === "READY" && !j.expired && (
              <Button size="sm" variant="outline" disabled={opening === j.id} onClick={() => void open(j)}>
                {opening === j.id ? <Loader2 className="animate-spin" /> : <Download />} {t("download")}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Filters({ report, url }: { report: ReportKey; url: ReturnType<typeof useUrlState<UrlKey>> }) {
  const t = useTranslations("reports");
  const tf = useTranslations("finance");
  const lang = useLocale();
  const years = useYears();
  const classes = useClasses();
  const yearId = url.get("examYear") || years.data?.find((y) => y.isCurrent)?.id || "";
  const exams = useQuery({ queryKey: ["exams", yearId], enabled: report === "exam-tabulation" && !!yearId, queryFn: () => api<ExamListItem[]>(`tenant/exams${qs({ academicYearId: yearId })}`) });
  const student = useQuery({
    queryKey: ["report-student", url.get("studentId")],
    enabled: report === "student-ledger" && !!url.get("studentId"),
    queryFn: () => api<{ student: { fullName: string; fullNameBn: string | null; studentNo: string } }>(`tenant/finance/students/${url.get("studentId")}/account`),
  });
  const sections = classes.data?.find((c) => c.id === url.get("classId"))?.sections ?? [];
  const sel = (id: string, labelText: string, key: UrlKey, options: { value: string; label: string }[], all = true) => (
    <Field id={id} label={labelText}>
      <Select value={url.get(key) || "__all"} onValueChange={(v) => url.set({ [key]: v === "__all" ? null : v, run: null })}>
        <SelectTrigger id={id} className="w-44"><SelectValue placeholder="—" /></SelectTrigger>
        <SelectContent>
          {all && <SelectItem value="__all">—</SelectItem>}
          {options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </Field>
  );
  const date = (key: "from" | "to", labelText: string) => (
    <Field id={`rf-${key}`} label={labelText}>
      <Input id={`rf-${key}`} type="date" className="w-40" value={url.get(key)} onChange={(e) => url.set({ [key]: e.target.value, run: null })} />
    </Field>
  );

  switch (report) {
    case "student-ledger":
      return (
        <>
          <div className="w-80">
            {url.get("studentId") && student.data ? (
              <Field id="rf-student" label={tf("student")}>
                <div className="flex h-9 items-center gap-2 rounded-md border bg-muted/40 px-3 text-sm">
                  <span className="flex-1 truncate">{lang === "bn" && student.data.student.fullNameBn ? student.data.student.fullNameBn : student.data.student.fullName} · {student.data.student.studentNo}</span>
                  <button type="button" aria-label="Clear" onClick={() => url.set({ studentId: null, run: null })}><X className="size-4" /></button>
                </div>
              </Field>
            ) : (
              <Field id="rf-student" label={tf("student")}><StudentPicker onPick={(s) => url.set({ studentId: s.id, run: "1" })} /></Field>
            )}
          </div>
          {date("from", tf("from"))}
          {date("to", tf("to"))}
        </>
      );
    case "outstanding-dues":
      return (
        <>
          {sel("rf-year", t("year"), "academicYearId", years.data?.map((y) => ({ value: y.id, label: y.name })) ?? [])}
          {sel("rf-class", tf("class"), "classId", classes.data?.map((c) => ({ value: c.id, label: localName(lang, c) })) ?? [])}
          {sections.length > 0 && sel("rf-section", t("section"), "sectionId", sections.map((s) => ({ value: s.id, label: `${s.name} · ${s.campus.name}` })))}
          {date("to", tf("dueDate"))}
          <Field id="rf-min" label={t("minDue")}>
            <Input id="rf-min" inputMode="decimal" className="num w-32 text-right" value={url.get("minDue")} onChange={(e) => url.set({ minDue: e.target.value, run: null })} />
          </Field>
        </>
      );
    case "daily-collection":
      return (
        <>
          {date("from", tf("from"))}
          {date("to", tf("to"))}
        </>
      );
    case "exam-tabulation":
      return (
        <>
          {sel("rf-ey", t("year"), "examYear", years.data?.map((y) => ({ value: y.id, label: y.name })) ?? [], false)}
          {sel(
            "rf-exam",
            t("pickExam"),
            "examClassId",
            exams.data?.flatMap((e) => e.classes.map((c) => ({ value: c.id, label: `${lang === "bn" && e.nameBn ? e.nameBn : e.name} · ${localName(lang, c.class)}` }))) ?? [],
            false,
          )}
        </>
      );
  }
}
