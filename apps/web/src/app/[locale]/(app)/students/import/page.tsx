"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Download, FileSpreadsheet, Loader2, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import type { ImportPreview } from "@shikkhadesk/shared";
import { Field, PageBody, PageHeader, Section, toastError } from "@/components/app/page";
import { ConfirmDialog } from "@/components/patterns/confirm-dialogs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/client/api";
import { useYears } from "@/lib/client/refs";
import { cn } from "@/lib/utils";

/** FR-032: preview with row-level errors; all-or-nothing commit. */
export default function ImportPage() {
  const t = useTranslations("import");
  const ts = useTranslations("students");
  const qc = useQueryClient();
  const years = useYears();
  const [yearId, setYearId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [result, setResult] = useState<{ imported: number; guardiansCreated: number; guardiansLinked: number } | null>(null);
  const year = yearId || years.data?.find((y) => y.isCurrent)?.id || "";

  const check = useMutation({
    mutationFn: async () => api<ImportPreview>("tenant/students/import/preview", { method: "POST", body: { academicYearId: year, csv: await file!.text(), fileName: file!.name } }),
    onSuccess: (p) => {
      setPreview(p);
      setResult(null);
    },
    onError: toastError,
  });
  const commit = useMutation({
    mutationFn: () => api<{ imported: number; guardiansCreated: number; guardiansLinked: number }>(`tenant/students/import/${preview!.jobId}/commit`, { method: "POST" }),
    onSuccess: (r) => {
      setResult(r);
      setPreview(null);
      setFile(null);
      toast.success(t("done", { count: r.imported, created: r.guardiansCreated, linked: r.guardiansLinked }));
      void qc.invalidateQueries({ queryKey: ["students"] });
    },
    onError: toastError,
  });

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("intro")}
        actions={
          <Button variant="outline" asChild>
            <a href="/api/bff/tenant/students/import/template" download>
              <Download /> {t("template")}
            </a>
          </Button>
        }
      />
      <PageBody>
        <form
          className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (file && year) check.mutate();
          }}
        >
          <Field id="y" label={ts("year")} className="w-40">
            <Select value={year} onValueChange={(v) => { setYearId(v); setPreview(null); }}>
              <SelectTrigger id="y" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{years.data?.map((y) => <SelectItem key={y.id} value={y.id}>{y.name}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <label className="flex h-9 flex-1 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-input px-3 text-sm hover:bg-accent focus-within:ring-3 focus-within:ring-ring/50">
            <FileSpreadsheet className="size-4 text-muted-foreground" />
            <span className="truncate">{file?.name ?? t("chooseFile")}</span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setPreview(null);
              }}
            />
          </label>
          <Button type="submit" disabled={!file || !year || check.isPending}>
            {check.isPending && <Loader2 className="animate-spin" />}
            {check.isPending ? t("checking") : t("preview")}
          </Button>
        </form>

        {result && (
          <p role="status" className="flex items-center gap-2 rounded-xl border border-success/40 bg-success-subtle p-4 text-sm text-success-subtle-foreground">
            <CheckCircle2 className="size-5" /> {t("done", { count: result.imported, created: result.guardiansCreated, linked: result.guardiansLinked })}
          </p>
        )}

        {preview && (
          <>
            <div className="grid gap-3 sm:grid-cols-4">
              {[
                [t("rows"), preview.totalRows, ""],
                [t("valid"), preview.validRows, "text-success"],
                [t("invalid"), preview.invalidRows, preview.invalidRows ? "text-destructive" : ""],
                [ts("guardians"), `${preview.guardians.new} + ${preview.guardians.existing}`, ""],
              ].map(([label, value, cls]) => (
                <div key={label as string} className="rounded-xl border bg-card p-4">
                  <p className="text-xs text-muted-foreground">{label}</p>
                  <p className={cn("text-2xl font-semibold tabular-nums", cls as string)}>{value}</p>
                </div>
              ))}
            </div>
            <p className="text-sm text-muted-foreground">
              {t("guardiansNew", { count: preview.guardians.new })} · {t("guardiansExisting", { count: preview.guardians.existing })}
            </p>

            {preview.issues.length > 0 ? (
              <Section title={`${t("issues")} (${preview.issues.length})`}>
                <p className="flex items-center gap-2 border-b bg-warning-subtle px-4 py-2 text-sm text-warning-subtle-foreground">
                  <TriangleAlert className="size-4" /> {t("fixHint")}
                </p>
                <div className="max-h-96 overflow-auto">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-surface-muted text-xs text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 text-right font-semibold">{t("row")}</th>
                        <th className="px-3 py-2 text-left font-semibold">{t("column")}</th>
                        <th className="px-3 py-2 text-left font-semibold">{t("problem")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {preview.issues.map((i, idx) => (
                        <tr key={idx}>
                          <td className="w-16 px-3 py-2 num">{i.row}</td>
                          <td className="px-3 py-2 font-mono text-xs">{i.column}</td>
                          <td className="px-3 py-2">{i.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Section>
            ) : (
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-success/40 bg-success-subtle p-4 text-sm text-success-subtle-foreground">
                <CheckCircle2 className="size-5" />
                <span className="flex-1">{t("valid")}: {preview.validRows}</span>
                <ConfirmDialog
                  trigger={<Button disabled={commit.isPending}>{commit.isPending ? t("importing") : t("commit", { count: preview.validRows })}</Button>}
                  title={t("commit", { count: preview.validRows })}
                  description={`${t("guardiansNew", { count: preview.guardians.new })} · ${t("guardiansExisting", { count: preview.guardians.existing })}`}
                  actionLabel={t("commit", { count: preview.validRows })}
                  onConfirm={() => commit.mutate()}
                />
              </div>
            )}

            <Section title={t("sample")}>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-surface-muted text-xs text-muted-foreground">
                    <tr>
                      {["row", "full_name", "class_code", "section", "roll_no", "guardian_name", "guardian_phone"].map((h) => (
                        <th key={h} className="px-3 py-2 text-left font-mono font-semibold">{h}</th>
                      ))}
                      <th />
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {preview.sample.slice(0, 20).map((r) => (
                      <tr key={r.row} className={cn(!r.valid && "bg-destructive-subtle/60")}>
                        <td className="px-3 py-1.5 num">{r.row}</td>
                        <td className="px-3 py-1.5">{r.full_name}</td>
                        <td className="px-3 py-1.5">{r.class_code}</td>
                        <td className="px-3 py-1.5">{r.section}</td>
                        <td className="px-3 py-1.5 num">{r.roll_no ?? ""}</td>
                        <td className="px-3 py-1.5">{r.guardian_name}</td>
                        <td className="px-3 py-1.5 font-mono text-xs">{r.guardian_phone}</td>
                        <td className="px-3 py-1.5">{r.valid ? <Badge variant="success">✓</Badge> : <Badge variant="destructive">!</Badge>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          </>
        )}
      </PageBody>
    </>
  );
}
