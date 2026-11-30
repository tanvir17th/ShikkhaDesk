"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FilePlus2, Pencil, Plus, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { FEE_CATEGORY, FEE_FREQUENCY, parseMoneyToMinor } from "@shikkhadesk/shared";
import { ErrorBlock, Field, LoadingBlock, PageBody, PageHeader, Section, toastError } from "@/components/app/page";
import { FormDialog } from "@/components/app/simple-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { api, ApiError, qs } from "@/lib/client/api";
import { type FeeStructure, type FeeType, minorToInput, Money, useMoney } from "@/lib/client/finance";
import { localName, useClasses, useYears } from "@/lib/client/refs";
import { useCan, useInstitutionId } from "@/lib/client/session";
import { useToday } from "@/lib/client/today";
import { useUrlState } from "@/lib/client/url-state";

/** FR-061: fee types and per-class fee structures; FR-062: bulk invoice generation. */
export function FeeSetup() {
  const t = useTranslations("finance");
  const tc = useTranslations("common");
  const lang = useLocale();
  const can = useCan();
  const qc = useQueryClient();
  const { institution } = useInstitutionId();
  const years = useYears();
  const url = useUrlState({ year: "" });
  const yearId = url.get("year") || years.data?.find((y) => y.isCurrent)?.id || "";
  const types = useQuery({ queryKey: ["fee-types", institution?.id], enabled: !!institution, queryFn: () => api<FeeType[]>(`tenant/finance/fee-types${qs({ institutionId: institution!.id })}`) });
  const structures = useQuery({ queryKey: ["fee-structures", yearId], enabled: !!yearId, queryFn: () => api<FeeStructure[]>(`tenant/finance/fee-structures${qs({ academicYearId: yearId })}`) });
  const manage = can("fee.manage");

  const toggle = async (ft: FeeType) => {
    try {
      await api(`tenant/finance/fee-types/${ft.id}`, { method: "PATCH", body: { isActive: !ft.isActive } });
      void qc.invalidateQueries({ queryKey: ["fee-types"] });
    } catch (e) {
      toastError(e);
    }
  };
  const remove = async (s: FeeStructure) => {
    if (!window.confirm(`${t("deleteStructure")}: ${s.name}?`)) return;
    try {
      await api(`tenant/finance/fee-structures/${s.id}`, { method: "DELETE" });
      void qc.invalidateQueries({ queryKey: ["fee-structures"] });
    } catch (e) {
      toastError(e);
    }
  };

  return (
    <>
      <PageHeader
        title={t("setupTitle")}
        description={t("structureHint")}
        actions={
          <Select value={yearId} onValueChange={(v) => url.set({ year: v })}>
            <SelectTrigger className="w-28" aria-label="Year"><SelectValue /></SelectTrigger>
            <SelectContent>{years.data?.map((y) => <SelectItem key={y.id} value={y.id}>{y.name}</SelectItem>)}</SelectContent>
          </Select>
        }
      />
      <PageBody>
        <Section title={t("structures")} actions={manage && types.data && <StructureDialog yearId={yearId} types={types.data} />}>
          {structures.isLoading ? <LoadingBlock /> : structures.error ? <ErrorBlock error={structures.error} onRetry={() => structures.refetch()} /> : !structures.data?.length ? (
            <p className="p-6 text-center text-sm text-muted-foreground">{tc("noResults")}</p>
          ) : (
            <ul className="divide-y">
              {structures.data.map((s) => (
                <li key={s.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{localName(lang, s.class)}</span>
                    <span className="text-sm text-muted-foreground">· {s.name}</span>
                    <Badge variant="outline">{s.campus?.name ?? t("allCampuses")}</Badge>
                    <span className="ml-auto flex items-center gap-1">
                      <Money minor={s.totalMinor} className="mr-2 text-sm font-semibold" />
                      {can("invoice.manage") && <GenerateDialog structure={s} />}
                      {manage && types.data && <StructureDialog yearId={yearId} types={types.data} existing={s} />}
                      {manage && (
                        <Button variant="ghost" size="icon-sm" aria-label={t("deleteStructure")} onClick={() => void remove(s)}><Trash2 /></Button>
                      )}
                    </span>
                  </div>
                  <ul className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-3">
                    {s.items.map((i) => (
                      <li key={i.id} className="flex justify-between gap-2 text-muted-foreground">
                        <span className="truncate">{i.label}</span>
                        <Money minor={i.amountMinor} className="text-foreground" />
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title={t("feeTypes")} actions={manage && institution && <FeeTypeDialog institutionId={institution.id} />}>
          {types.isLoading ? <LoadingBlock /> : types.error ? <ErrorBlock error={types.error} /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface-muted text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 text-left font-semibold">{tc("code")}</th>
                    <th className="px-4 py-2 text-left font-semibold">{tc("name")}</th>
                    <th className="px-4 py-2 text-left font-semibold">{t("category")}</th>
                    <th className="px-4 py-2 text-left font-semibold">{t("frequency")}</th>
                    <th className="px-4 py-2 text-left font-semibold">{tc("status")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {types.data?.map((ft) => (
                    <tr key={ft.id}>
                      <td className="px-4 py-2 font-mono text-xs">{ft.code}</td>
                      <td className="px-4 py-2">{localName(lang, ft)}</td>
                      <td className="px-4 py-2">{t(`categories.${ft.category}` as "categories.TUITION")}</td>
                      <td className="px-4 py-2">{t(`frequencies.${ft.frequency}` as "frequencies.MONTHLY")}</td>
                      <td className="px-4 py-2">
                        <label className="inline-flex items-center gap-2">
                          <Switch checked={ft.isActive} disabled={!manage} onCheckedChange={() => void toggle(ft)} aria-label={tc("active")} />
                          <span className="text-xs text-muted-foreground">{ft.isActive ? tc("active") : tc("inactive")}</span>
                        </label>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      </PageBody>
    </>
  );
}

function FeeTypeDialog({ institutionId }: { institutionId: string }) {
  const t = useTranslations("finance");
  const tc = useTranslations("common");
  const qc = useQueryClient();
  const [v, setV] = useState({ code: "", name: "", nameBn: "", category: "OTHER", frequency: "ONE_TIME" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const submit = async () => {
    setPending(true);
    try {
      await api("tenant/finance/fee-types", { method: "POST", body: { institutionId, ...v, code: v.code.toUpperCase(), nameBn: v.nameBn || null } });
      void qc.invalidateQueries({ queryKey: ["fee-types"] });
      setV({ code: "", name: "", nameBn: "", category: "OTHER", frequency: "ONE_TIME" });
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
    <FormDialog trigger={<Button size="sm" variant="outline"><Plus /> {t("addFeeType")}</Button>} title={t("addFeeType")} onSubmit={submit} pending={pending}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="ft-code" label={tc("code")} error={errors.code} required><Input id="ft-code" value={v.code} onChange={(e) => setV({ ...v, code: e.target.value })} /></Field>
        <Field id="ft-name" label={tc("name")} error={errors.name} required><Input id="ft-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        <Field id="ft-namebn" label={tc("nameBn")} className="sm:col-span-2"><Input id="ft-namebn" lang="bn" value={v.nameBn} onChange={(e) => setV({ ...v, nameBn: e.target.value })} /></Field>
        <Field id="ft-cat" label={t("category")}>
          <Select value={v.category} onValueChange={(c) => setV({ ...v, category: c })}>
            <SelectTrigger id="ft-cat" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{FEE_CATEGORY.map((c) => <SelectItem key={c} value={c}>{t(`categories.${c}`)}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        <Field id="ft-freq" label={t("frequency")}>
          <Select value={v.frequency} onValueChange={(c) => setV({ ...v, frequency: c })}>
            <SelectTrigger id="ft-freq" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{FEE_FREQUENCY.map((c) => <SelectItem key={c} value={c}>{t(`frequencies.${c}`)}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
      </div>
    </FormDialog>
  );
}

type Line = { feeTypeId: string; label: string; amount: string };

function StructureDialog({ yearId, types, existing }: { yearId: string; types: FeeType[]; existing?: FeeStructure }) {
  const t = useTranslations("finance");
  const tc = useTranslations("common");
  const lang = useLocale();
  const qc = useQueryClient();
  const { institution } = useInstitutionId();
  const classes = useClasses();
  const active = types.filter((x) => x.isActive);
  const [v, setV] = useState({ classId: existing?.classId ?? "", campusId: existing?.campusId ?? "", name: existing?.name ?? "" });
  const [lines, setLines] = useState<Line[]>(
    existing?.items.map((i) => ({ feeTypeId: i.feeTypeId, label: i.label, amount: minorToInput(i.amountMinor) })) ?? [{ feeTypeId: active[0]?.id ?? "", label: "", amount: "" }],
  );
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const { money } = useMoney();
  const parsed = lines.map((l) => parseMoneyToMinor(l.amount));
  const total = parsed.reduce<bigint>((s, x) => s + (x ?? 0n), 0n);

  const submit = async () => {
    if (!v.classId || !v.name.trim()) return setError(tc("required")), false;
    if (parsed.some((x) => x == null || x <= 0n) || lines.some((l) => !l.feeTypeId || !l.label.trim())) return setError(t("badAmount")), false;
    setPending(true);
    try {
      const body = {
        institutionId: institution!.id, academicYearId: yearId, classId: v.classId, campusId: v.campusId || null, name: v.name,
        items: lines.map((l, i) => ({ feeTypeId: l.feeTypeId, label: l.label, amountMinor: parsed[i]!.toString() })),
      };
      await api(existing ? `tenant/finance/fee-structures/${existing.id}` : "tenant/finance/fee-structures", { method: existing ? "PUT" : "POST", body });
      void qc.invalidateQueries({ queryKey: ["fee-structures"] });
      return true;
    } catch (e) {
      toastError(e);
      return false;
    } finally {
      setPending(false);
    }
  };

  return (
    <FormDialog
      wide
      trigger={existing ? <Button variant="ghost" size="icon-sm" aria-label={t("editStructure")}><Pencil /></Button> : <Button size="sm" variant="outline"><Plus /> {t("addStructure")}</Button>}
      title={existing ? t("editStructure") : t("addStructure")}
      description={t("structureHint")}
      onSubmit={submit}
      pending={pending}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Field id="fs-class" label={t("class")} required>
          <Select value={v.classId} onValueChange={(c) => setV({ ...v, classId: c, name: v.name || `${classes.data?.find((x) => x.id === c)?.name ?? ""} fees` })}>
            <SelectTrigger id="fs-class" className="w-full"><SelectValue placeholder="—" /></SelectTrigger>
            <SelectContent>{classes.data?.map((c) => <SelectItem key={c.id} value={c.id}>{localName(lang, c)}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        <Field id="fs-campus" label={t("campus")}>
          <Select value={v.campusId || "all"} onValueChange={(c) => setV({ ...v, campusId: c === "all" ? "" : c })}>
            <SelectTrigger id="fs-campus" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("allCampuses")}</SelectItem>
              {institution?.campuses.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
        <Field id="fs-name" label={t("structureName")} required><Input id="fs-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
      </div>
      <div className="space-y-2">
        {lines.map((l, i) => (
          <div key={i} className="grid grid-cols-[1fr_1.4fr_8rem_auto] items-end gap-2">
            <Field id={`fl-type-${i}`} label={i === 0 ? t("feeType") : ""}>
              <Select value={l.feeTypeId} onValueChange={(x) => setLines(lines.map((y, j) => (j === i ? { ...y, feeTypeId: x, label: y.label || localName(lang, types.find((f) => f.id === x)!) } : y)))}>
                <SelectTrigger id={`fl-type-${i}`} className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{active.map((f) => <SelectItem key={f.id} value={f.id}>{localName(lang, f)}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field id={`fl-label-${i}`} label={i === 0 ? t("lineLabel") : ""}>
              <Input id={`fl-label-${i}`} value={l.label} onChange={(e) => setLines(lines.map((y, j) => (j === i ? { ...y, label: e.target.value } : y)))} />
            </Field>
            <Field id={`fl-amt-${i}`} label={i === 0 ? t("amountTk") : ""}>
              <Input id={`fl-amt-${i}`} inputMode="decimal" className="num text-right" aria-invalid={l.amount !== "" && parsed[i] == null} value={l.amount} onChange={(e) => setLines(lines.map((y, j) => (j === i ? { ...y, amount: e.target.value } : y)))} />
            </Field>
            <Button type="button" variant="ghost" size="icon" aria-label={tc("cancel")} disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 /></Button>
          </div>
        ))}
        <div className="flex items-center justify-between">
          <Button type="button" size="sm" variant="outline" onClick={() => setLines([...lines, { feeTypeId: active[0]?.id ?? "", label: "", amount: "" }])}><Plus /> {t("addLine")}</Button>
          <span className="text-sm">{t("total")}: <strong className="num">{money(total)}</strong></span>
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </FormDialog>
  );
}

interface BulkPreview {
  dryRun: boolean; students: number; toCreate: number; skipped: number; perStudentMinor: string; totalMinor: string; created?: number;
  rows?: { studentId: string; studentNo: string; fullName: string; section: string; rollNo: number | null; alreadyBilled: boolean }[];
}

function GenerateDialog({ structure }: { structure: FeeStructure }) {
  const t = useTranslations("finance");
  const qc = useQueryClient();
  const today = useToday();
  const classes = useClasses();
  const sections = classes.data?.find((c) => c.id === structure.classId)?.sections ?? [];
  const [itemIds, setItemIds] = useState<string[]>(structure.items.filter((i) => i.feeType.frequency === "MONTHLY" && i.feeType.category === "TUITION").map((i) => i.id));
  const [v, setV] = useState({ period: "", issueDate: "", dueDate: "", sectionId: "" });
  const [preview, setPreview] = useState<BulkPreview | null>(null);
  const [pending, setPending] = useState(false);
  const { money } = useMoney();
  const body = (dryRun: boolean) => ({
    feeStructureId: structure.id, itemIds, period: v.period || today.slice(0, 7), issueDate: v.issueDate || today, dueDate: v.dueDate || today,
    sectionId: v.sectionId || undefined, dryRun,
  });
  const run = async (dryRun: boolean) => {
    setPending(true);
    try {
      const r = await api<BulkPreview>("tenant/finance/invoices/bulk", { method: "POST", body: body(dryRun) });
      if (dryRun) {
        setPreview(r);
        return false;
      }
      toast.success(t("generated", { count: r.created ?? 0 }));
      void qc.invalidateQueries({ queryKey: ["invoices"] });
      setPreview(null);
      return true;
    } catch (e) {
      toastError(e);
      return false;
    } finally {
      setPending(false);
    }
  };
  const invalidate = () => setPreview(null);

  return (
    <FormDialog
      wide
      trigger={<Button size="sm" variant="outline"><FilePlus2 /> {t("generate")}</Button>}
      title={t("generateTitle", { name: structure.name })}
      submitLabel={preview ? t("confirmGenerate", { count: preview.toCreate }) : t("preview")}
      onSubmit={() => run(!preview)}
      pending={pending || (!!preview && preview.toCreate === 0)}
    >
      <fieldset className="space-y-1.5">
        <legend className="text-sm font-medium">{t("linesToBill")}</legend>
        {structure.items.map((i) => (
          <label key={i.id} className="flex items-center gap-2 text-sm">
            <Checkbox checked={itemIds.includes(i.id)} onCheckedChange={(c) => (setItemIds(c ? [...itemIds, i.id] : itemIds.filter((x) => x !== i.id)), invalidate())} />
            <span className="flex-1">{i.label}</span>
            <Money minor={i.amountMinor} />
          </label>
        ))}
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="g-period" label={t("period")} hint={t("periodHint")} required>
          <Input id="g-period" placeholder={today.slice(0, 7)} value={v.period} onChange={(e) => (setV({ ...v, period: e.target.value }), invalidate())} />
        </Field>
        <Field id="g-section" label={t("class")}>
          <Select value={v.sectionId || "all"} onValueChange={(x) => (setV({ ...v, sectionId: x === "all" ? "" : x }), invalidate())}>
            <SelectTrigger id="g-section" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("allSections")}</SelectItem>
              {sections.map((s) => <SelectItem key={s.id} value={s.id}>{s.name} · {s.campus.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
        <Field id="g-issue" label={t("issueDate")}><Input id="g-issue" type="date" value={v.issueDate || today} onChange={(e) => (setV({ ...v, issueDate: e.target.value }), invalidate())} /></Field>
        <Field id="g-due" label={t("dueDate")}><Input id="g-due" type="date" value={v.dueDate || today} onChange={(e) => (setV({ ...v, dueDate: e.target.value }), invalidate())} /></Field>
      </div>
      {preview && (
        <div className="rounded-lg border bg-muted/40 p-3 text-sm" aria-live="polite">
          <p className="font-medium">{t("previewSummary", { create: preview.toCreate, skipped: preview.skipped, total: money(preview.totalMinor) })}</p>
          <p className="text-muted-foreground">{t("perStudent")}: {money(preview.perStudentMinor)}</p>
          {!!preview.rows?.length && (
            <ul className="mt-2 max-h-40 overflow-auto text-xs">
              {preview.rows.map((r) => (
                <li key={r.studentId} className="flex justify-between gap-2 py-0.5">
                  <span>{r.section}{r.rollNo ? ` #${r.rollNo}` : ""} · {r.fullName}</span>
                  {r.alreadyBilled && <span className="text-muted-foreground">{t("alreadyBilled")}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </FormDialog>
  );
}
