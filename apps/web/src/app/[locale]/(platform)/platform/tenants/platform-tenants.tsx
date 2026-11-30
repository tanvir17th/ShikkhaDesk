"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronRight, Copy, Loader2, Plus, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { createTenantSchema, TENANT_STATUS } from "@shikkhadesk/shared";
import { EmptyBlock, ErrorBlock, Field, LoadingBlock, PageBody, PageHeader, toastError } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Link, useRouter } from "@/i18n/navigation";
import { api, qs } from "@/lib/client/api";
import { PlatformStatus, usePlatformFmt, type Plan, type TenantRow } from "@/lib/client/platform";
import { useCan } from "@/lib/client/session";
import { useUrlState } from "@/lib/client/url-state";

/** FR-010 — every tenant, searchable and filterable; provisioning wizard. */
export function PlatformTenants() {
  const t = useTranslations("platform");
  const f = usePlatformFmt();
  const can = useCan();
  const url = useUrlState({ search: "", status: "" });
  const [creating, setCreating] = useState(false);
  const q = useQuery({
    queryKey: ["platform-tenants", url.get("search"), url.get("status")],
    queryFn: () => api<TenantRow[]>(`platform/tenants${qs({ search: url.get("search") || undefined, status: url.get("status") || undefined })}`),
  });
  return (
    <>
      <PageHeader title={t("tenants.title")} description={t("tenants.description")} actions={can("platform.tenants.manage") && <Button onClick={() => setCreating(true)}><Plus /> {t("tenants.create")}</Button>} />
      <PageBody>
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-60 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label={t("tenants.search")} placeholder={t("tenants.search")} className="pl-8" defaultValue={url.get("search")} onChange={(e) => url.set({ search: e.target.value })} />
          </div>
          <Select value={url.get("status") || "all"} onValueChange={(v) => url.set({ status: v === "all" ? null : v })}>
            <SelectTrigger aria-label={t("tenants.statusFilter")} className="w-44"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("tenants.allStatuses")}</SelectItem>
              {TENANT_STATUS.map((s) => <SelectItem key={s} value={s}>{t(`status.tenant.${s}`)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {q.isLoading ? <LoadingBlock rows={8} /> : q.error || !q.data ? <ErrorBlock error={q.error} onRetry={() => q.refetch()} /> : !q.data.length ? <EmptyBlock>{t("tenants.none")}</EmptyBlock> : (
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full text-sm" data-density="compact">
              <thead className="bg-surface-muted text-xs text-muted-foreground">
                <tr>
                  {["name", "institutions", "students", "plan", "status", "created"].map((c) => (
                    <th key={c} scope="col" className={`px-3 py-2 font-semibold ${["institutions", "students"].includes(c) ? "text-right" : "text-left"}`}>{t(`tenants.col.${c}` as "tenants.col.name")}</th>
                  ))}
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody className="divide-y">
                {q.data.map((row) => (
                  <tr key={row.id} className="hover:bg-muted/40">
                    <td className="px-3 py-2">
                      <Link href={`/platform/tenants/${row.id}`} className="font-medium hover:underline">{row.name}</Link>
                      <span className="block font-mono text-xs text-muted-foreground">{row.slug}.shikkhadesk.com</span>
                    </td>
                    <td className="num px-3 py-2 text-right">{f.number(row.institutionCount)}</td>
                    <td className="num px-3 py-2 text-right">{f.number(row.activeStudents)}</td>
                    <td className="px-3 py-2">{row.subscription ? <><span className="font-medium">{row.subscription.planName}</span> <PlatformStatus kind="subscription" status={row.subscription.status} /></> : "—"}</td>
                    <td className="px-3 py-2"><PlatformStatus kind="tenant" status={row.status} /></td>
                    <td className="num px-3 py-2 whitespace-nowrap text-muted-foreground">{f.date(row.createdAt)}</td>
                    <td className="px-2"><Link href={`/platform/tenants/${row.id}`} aria-label={t("tenants.open", { name: row.name })}><ChevronRight className="size-4 text-muted-foreground" /></Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <CreateTenantWizard open={creating} onOpenChange={setCreating} />
      </PageBody>
    </>
  );
}

const EMPTY = {
  name: "", slug: "", planCode: "STARTER", defaultLocale: "bn" as "bn" | "en",
  withInstitution: true, instCode: "", instName: "", instNameBn: "", instType: "SCHOOL", eiin: "", campusCode: "MAIN", campusName: "Main Campus",
  ownerName: "", ownerId: "", tempPassword: true,
};

/** Tenant + first institution & campus + owner, provisioned in ONE transaction by the API. */
function CreateTenantWizard({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const t = useTranslations("platform.wizard");
  const ti = useTranslations("institution");
  const qc = useQueryClient();
  const router = useRouter();
  const plans = useQuery({ queryKey: ["platform-plans"], enabled: open, queryFn: () => api<Plan[]>("platform/plans") });
  const [step, setStep] = useState(0);
  const [v, setV] = useState(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<{ id: string; temporaryPassword: string | null; owner: { existingAccount: boolean; activated: boolean } } | null>(null);
  const [copied, setCopied] = useState(false);
  const set = (patch: Partial<typeof EMPTY>) => setV((x) => ({ ...x, ...patch }));
  const close = (o: boolean) => {
    if (!o) {
      setStep(0);
      setV(EMPTY);
      setErrors({});
      setDone(null);
    }
    onOpenChange(o);
  };
  const body = () => ({
    name: v.name, slug: v.slug, planCode: v.planCode, defaultLocale: v.defaultLocale,
    owner: { identifier: v.ownerId, fullName: v.ownerName, issueTemporaryPassword: v.tempPassword },
    institution: v.withInstitution
      ? { code: v.instCode, name: v.instName || v.name, nameBn: v.instNameBn || null, type: v.instType, eiin: v.eiin || null, campus: { code: v.campusCode, name: v.campusName } }
      : undefined,
  });
  const STEP_FIELDS = [["name", "slug", "planCode"], ["institution"], ["owner"]];
  const next = () => {
    const parsed = createTenantSchema.safeParse(body());
    const errs = parsed.success ? {} : Object.fromEntries(parsed.error.issues.map((i) => [i.path.join("."), i.message]));
    const mine = Object.entries(errs).filter(([k]) => STEP_FIELDS[step]!.some((p) => k === p || k.startsWith(`${p}.`)));
    setErrors(Object.fromEntries(mine));
    if (!mine.length) setStep((s) => s + 1);
  };
  const submit = async () => {
    const parsed = createTenantSchema.safeParse(body());
    if (!parsed.success) return setErrors(Object.fromEntries(parsed.error.issues.map((i) => [i.path.join("."), i.message])));
    setSaving(true);
    try {
      const r = await api<{ id: string; temporaryPassword: string | null; owner: { existingAccount: boolean; activated: boolean } }>("platform/tenants", { method: "POST", body: parsed.data });
      setDone(r);
      void qc.invalidateQueries({ queryKey: ["platform-tenants"] });
      void qc.invalidateQueries({ queryKey: ["platform-dashboard"] });
    } catch (e) {
      toastError(e);
    } finally {
      setSaving(false);
    }
  };
  const err = (k: string) => errors[k];
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{done ? t("doneTitle") : t("title")}</DialogTitle>
          {!done && <DialogDescription>{t("step", { n: step + 1, of: 3 })} · {t(`steps.${step}` as "steps.0")}</DialogDescription>}
        </DialogHeader>
        {done ? (
          <div className="space-y-3 text-sm">
            <p>{t("doneHint")}</p>
            {done.temporaryPassword ? (
              <>
                <Field id="w-temp" label={t("tempPassword")}>
                  <div className="flex gap-2">
                    <Input id="w-temp" readOnly value={done.temporaryPassword} className="font-mono" onFocus={(e) => e.currentTarget.select()} />
                    <Button type="button" variant="outline" onClick={() => void navigator.clipboard.writeText(done.temporaryPassword!).then(() => setCopied(true))}>{copied ? <Check /> : <Copy />}</Button>
                  </div>
                </Field>
                <p className="rounded-md bg-warning-subtle px-3 py-2 text-xs text-warning-subtle-foreground">{t("tempOnce")}</p>
              </>
            ) : (
              <p className="text-muted-foreground">{done.owner.existingAccount ? t("existingOwner") : t("invitedOwner")}</p>
            )}
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {step === 0 && (
              <>
                <Field id="w-name" label={t("schoolName")} error={err("name")} className="sm:col-span-2">
                  <Input id="w-name" value={v.name} onChange={(e) => set({ name: e.target.value, slug: v.slug || "" })} />
                </Field>
                <Field id="w-slug" label={t("subdomain")} error={err("slug")}>
                  <Input id="w-slug" className="font-mono" value={v.slug} placeholder="dhaka-model" onChange={(e) => set({ slug: e.target.value.toLowerCase() })} />
                </Field>
                <Field id="w-plan" label={t("plan")} error={err("planCode")}>
                  <Select value={v.planCode} onValueChange={(x) => set({ planCode: x })}>
                    <SelectTrigger id="w-plan" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>{plans.data?.filter((p) => p.isActive).map((p) => <SelectItem key={p.code} value={p.code}>{p.name} ({p.code})</SelectItem>)}</SelectContent>
                  </Select>
                </Field>
                <Field id="w-locale" label={t("language")}>
                  <Select value={v.defaultLocale} onValueChange={(x) => set({ defaultLocale: x as "bn" | "en" })}>
                    <SelectTrigger id="w-locale" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="bn">বাংলা</SelectItem><SelectItem value="en">English</SelectItem></SelectContent>
                  </Select>
                </Field>
                <p className="text-xs text-muted-foreground sm:col-span-2">{t("trialHint")}</p>
              </>
            )}
            {step === 1 && (
              <>
                <label className="flex items-center gap-2 text-sm sm:col-span-2"><Checkbox checked={v.withInstitution} onCheckedChange={(x) => set({ withInstitution: x === true })} /> {t("withInstitution")}</label>
                {v.withInstitution && (
                  <>
                    <Field id="w-icode" label={t("instCode")} error={err("institution.code")}><Input id="w-icode" className="font-mono" value={v.instCode} onChange={(e) => set({ instCode: e.target.value.toUpperCase() })} /></Field>
                    <Field id="w-itype" label={t("instType")}>
                      <Select value={v.instType} onValueChange={(x) => set({ instType: x })}>
                        <SelectTrigger id="w-itype" className="w-full"><SelectValue /></SelectTrigger>
                        <SelectContent>{["SCHOOL", "COLLEGE", "SCHOOL_AND_COLLEGE", "MADRASA", "OTHER"].map((x) => <SelectItem key={x} value={x}>{ti(`types.${x}` as "types.SCHOOL")}</SelectItem>)}</SelectContent>
                      </Select>
                    </Field>
                    <Field id="w-iname" label={t("instName")} error={err("institution.name")} className="sm:col-span-2"><Input id="w-iname" value={v.instName} placeholder={v.name} onChange={(e) => set({ instName: e.target.value })} /></Field>
                    <Field id="w-inamebn" label={t("instNameBn")}><Input id="w-inamebn" lang="bn" value={v.instNameBn} onChange={(e) => set({ instNameBn: e.target.value })} /></Field>
                    <Field id="w-eiin" label="EIIN" error={err("institution.eiin")}><Input id="w-eiin" inputMode="numeric" className="num" value={v.eiin} onChange={(e) => set({ eiin: e.target.value })} /></Field>
                    <Field id="w-ccode" label={t("campusCode")} error={err("institution.campus.code")}><Input id="w-ccode" className="font-mono" value={v.campusCode} onChange={(e) => set({ campusCode: e.target.value.toUpperCase() })} /></Field>
                    <Field id="w-cname" label={t("campusName")} error={err("institution.campus.name")}><Input id="w-cname" value={v.campusName} onChange={(e) => set({ campusName: e.target.value })} /></Field>
                  </>
                )}
              </>
            )}
            {step === 2 && (
              <>
                <Field id="w-oname" label={t("ownerName")} error={err("owner.fullName")} className="sm:col-span-2"><Input id="w-oname" value={v.ownerName} onChange={(e) => set({ ownerName: e.target.value })} /></Field>
                <Field id="w-oid" label={t("ownerId")} error={err("owner.identifier")} className="sm:col-span-2"><Input id="w-oid" value={v.ownerId} placeholder="principal@school.edu.bd / 017XXXXXXXX" onChange={(e) => set({ ownerId: e.target.value })} /></Field>
                <label className="flex items-start gap-2 text-sm sm:col-span-2">
                  <Checkbox className="mt-0.5" checked={v.tempPassword} onCheckedChange={(x) => set({ tempPassword: x === true })} />
                  <span>{t("issueTemp")}<span className="block text-xs text-muted-foreground">{t("issueTempHint")}</span></span>
                </label>
              </>
            )}
          </div>
        )}
        <DialogFooter>
          {done ? (
            <>
              <Button variant="outline" onClick={() => close(false)}>{t("close")}</Button>
              <Button onClick={() => { close(false); router.push(`/platform/tenants/${done.id}`); }}>{t("openTenant")}</Button>
            </>
          ) : (
            <>
              {step > 0 && <Button variant="ghost" onClick={() => setStep((s) => s - 1)}>{t("back")}</Button>}
              {step < 2 ? <Button onClick={next}>{t("next")}</Button> : <Button disabled={saving} onClick={() => void submit()}>{saving && <Loader2 className="animate-spin" />} {t("create")}</Button>}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
