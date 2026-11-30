"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ImagePlus, Loader2, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { campusSchema, departmentSchema, INSTITUTION_TYPE, institutionProfileSchema, patchOf, type TenantSettings } from "@shikkhadesk/shared";
import { ErrorBlock, Field, LoadingBlock, PageBody, PageHeader, Section, toastError } from "@/components/app/page";
import { FormDialog } from "@/components/app/simple-dialog";
import { LogoMark } from "@/components/brand/logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/client/api";
import { useZodForm } from "@/lib/client/form";
import { useApiMutation } from "@/lib/client/mutate";
import { useCan, useInstitutionId } from "@/lib/client/session";
import type { InstitutionDetail } from "@/lib/client/types";
import { fileUrl, uploadFile } from "@/lib/client/upload";

/** FR-017 – FR-019. */
export default function InstitutionSettingsPage() {
  const t = useTranslations("institution");
  const { institution } = useInstitutionId();
  const q = useQuery({ queryKey: ["institution", institution?.id], enabled: !!institution, queryFn: () => api<InstitutionDetail>(`tenant/institutions/${institution!.id}`) });
  return (
    <>
      <PageHeader title={t("title")} />
      <PageBody>
        {!q.data ? q.error ? <ErrorBlock error={q.error} onRetry={() => q.refetch()} /> : <LoadingBlock rows={8} /> : (
          <>
            <ProfileForm inst={q.data} />
            <Policies />
            <div className="grid gap-4 lg:grid-cols-2">
              <Campuses inst={q.data} />
              <Departments inst={q.data} />
            </div>
          </>
        )}
      </PageBody>
    </>
  );
}

/** Tenant-level policies (FR-052). Owners change them; admins can see them. */
function Policies() {
  const t = useTranslations("institution");
  const can = useCan();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["tenant-settings"], enabled: can("tenant.settings.read"), queryFn: () => api<TenantSettings>("tenant/settings") });
  const [saving, setSaving] = useState(false);
  if (!can("tenant.settings.read")) return null;
  const readOnly = !can("tenant.settings.manage");
  const update = async (patch: Partial<TenantSettings>) => {
    setSaving(true);
    try {
      qc.setQueryData(["tenant-settings"], await api<TenantSettings>("tenant/settings", { method: "PATCH", body: patch }));
      toast.success(t("policySaved"));
    } catch (e) {
      toastError(e);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Section title={t("policies")}>
      {!q.data ? (
        q.error ? <ErrorBlock error={q.error} onRetry={() => q.refetch()} /> : <LoadingBlock rows={1} />
      ) : (
        <ul className="divide-y">
          {(["notifyGuardianOnAbsence", "smsAnnouncements", "pushNotifications"] as const).map((key) => (
            <li key={key} className="flex items-start gap-4 px-4 py-4">
              <div className="min-w-0 flex-1">
                <label htmlFor={`p-${key}`} className="text-sm font-medium">{t(`policy.${key}.label`)}</label>
                <p id={`p-${key}-hint`} className="mt-0.5 text-xs text-muted-foreground">{t(`policy.${key}.hint`)}</p>
              </div>
              <Switch
                id={`p-${key}`}
                aria-describedby={`p-${key}-hint`}
                checked={q.data![key]}
                disabled={readOnly || saving}
                onCheckedChange={(v) => void update({ [key]: v })}
              />
            </li>
          ))}
          {readOnly && <li className="px-4 py-2 text-xs text-muted-foreground">{t("ownerOnly")}</li>}
        </ul>
      )}
    </Section>
  );
}

function ProfileForm({ inst }: { inst: InstitutionDetail }) {
  const t = useTranslations("institution");
  const tc = useTranslations("common");
  const can = useCan();
  const qc = useQueryClient();
  const readOnly = !can("institution.manage");
  const schema = patchOf(institutionProfileSchema);
  const form = useZodForm(schema, {
    name: inst.name, nameBn: inst.nameBn, type: inst.type as "SCHOOL", eiin: inst.eiin, phone: inst.phone, email: inst.email,
    website: inst.website, addressLine: inst.addressLine, district: inst.district, timezone: inst.timezone,
  });
  const { run, pending } = useApiMutation([["institution", inst.id], ["institutions"]], form.setErrors);
  const [logo, setLogo] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (inst.logoFileId) void fileUrl(inst.logoFileId).then(setLogo).catch(() => setLogo(null));
  }, [inst.logoFileId]);

  const onLogo = async (file: File) => {
    setUploading(true);
    try {
      const fileId = await uploadFile("INSTITUTION_LOGO", file);
      await api(`tenant/institutions/${inst.id}`, { method: "PATCH", body: { logoFileId: fileId } });
      setLogo(await fileUrl(fileId));
      toast.success(tc("saved"));
      void qc.invalidateQueries({ queryKey: ["logo"] });
    } catch (e) {
      toastError(e);
    } finally {
      setUploading(false);
    }
  };

  const text = (k: "name" | "nameBn" | "eiin" | "phone" | "email" | "website" | "addressLine" | "district" | "timezone", label: string, extra: React.ComponentProps<"input"> = {}) => (
    <Field id={`i-${k}`} label={label} error={form.errors[k]}>
      <Input id={`i-${k}`} name={k} disabled={readOnly} value={(form.values[k] as string) ?? ""} onChange={(e) => form.set(k, e.target.value || null)} {...extra} />
    </Field>
  );

  return (
    <Section title={t("profile")}>
      <form
        noValidate
        className="grid gap-6 p-4 lg:grid-cols-[12rem_1fr]"
        onSubmit={(e) => {
          e.preventDefault();
          const d = form.validate();
          if (d) void run(`tenant/institutions/${inst.id}`, "PATCH", d);
        }}
      >
        <div className="space-y-2">
          <p className="text-sm font-medium">{t("logo")}</p>
          <div className="flex size-32 items-center justify-center rounded-xl border bg-background">
            {/* eslint-disable-next-line @next/next/no-img-element -- presigned URL */}
            {logo ? <img src={logo} alt={inst.name} className="size-28 object-contain" /> : <LogoMark className="size-20 opacity-40" />}
          </div>
          {!readOnly && (
            <>
              <Button type="button" size="sm" variant="outline" disabled={uploading} onClick={() => fileInput.current?.click()}>
                {uploading ? <Loader2 className="animate-spin" /> : <ImagePlus />} {uploading ? t("uploading") : t("uploadLogo")}
              </Button>
              <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => e.target.files?.[0] && onLogo(e.target.files[0])} />
              <p className="text-xs text-muted-foreground">{t("logoHint")}</p>
            </>
          )}
        </div>
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            {text("name", tc("name"))}
            {text("nameBn", tc("nameBn"), { lang: "bn" })}
            <Field id="i-type" label={t("type")}>
              <Select value={form.values.type} onValueChange={(v) => form.set("type", v as "SCHOOL")} disabled={readOnly}>
                <SelectTrigger id="i-type" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{INSTITUTION_TYPE.map((x) => <SelectItem key={x} value={x}>{t(`types.${x}`)}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            {text("eiin", t("eiin"), { inputMode: "numeric" })}
            {text("phone", tc("phone"), { inputMode: "tel" })}
            {text("email", tc("email"), { type: "email" })}
            {text("website", t("website"), { type: "url" })}
            {text("district", t("district"))}
            {text("addressLine", tc("address"))}
            {text("timezone", t("timezone"))}
          </div>
          {!readOnly && (
            <div className="flex justify-end">
              <Button type="submit" disabled={pending}>{pending ? tc("saving") : tc("save")}</Button>
            </div>
          )}
        </div>
      </form>
    </Section>
  );
}

function Campuses({ inst }: { inst: InstitutionDetail }) {
  const t = useTranslations("institution");
  const tc = useTranslations("common");
  const can = useCan();
  const form = useZodForm(campusSchema.omit({ institutionId: true }), { isActive: true });
  const { run, pending } = useApiMutation([["institution", inst.id], ["institutions"]], form.setErrors);
  return (
    <Section
      title={t("campuses")}
      actions={can("campus.manage") && (
        <FormDialog trigger={<Button size="sm" variant="outline"><Plus /> {t("addCampus")}</Button>} title={t("addCampus")} pending={pending} onSubmit={() => { const d = form.validate(); return d ? run("tenant/campuses", "POST", { ...d, institutionId: inst.id }) : false; }}>
          <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
            <Field id="cp-code" label={tc("code")} error={form.errors.code} required><Input id="cp-code" name="code" value={form.values.code ?? ""} onChange={(e) => form.set("code", e.target.value)} /></Field>
            <Field id="cp-name" label={tc("name")} error={form.errors.name} required><Input id="cp-name" name="name" value={form.values.name ?? ""} onChange={(e) => form.set("name", e.target.value)} /></Field>
          </div>
          <Field id="cp-addr" label={tc("address")}><Input id="cp-addr" value={form.values.address ?? ""} onChange={(e) => form.set("address", e.target.value)} /></Field>
        </FormDialog>
      )}
    >
      <ul className="divide-y text-sm">
        {inst.campuses.map((c) => (
          <li key={c.id} className="flex items-center gap-3 px-4 py-2.5">
            <Badge variant="outline" className="font-mono">{c.code}</Badge>
            <span className="flex-1">{c.name}<span className="block text-xs text-muted-foreground">{c.address}</span></span>
            {!c.isActive && <Badge variant="muted">{tc("inactive")}</Badge>}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Departments({ inst }: { inst: InstitutionDetail }) {
  const t = useTranslations("institution");
  const tc = useTranslations("common");
  const can = useCan();
  const form = useZodForm(departmentSchema.omit({ institutionId: true }), { isActive: true });
  const { run, pending } = useApiMutation([["institution", inst.id], ["departments"]], form.setErrors);
  return (
    <Section
      title={t("departments")}
      actions={can("institution.manage") && (
        <FormDialog trigger={<Button size="sm" variant="outline"><Plus /> {t("addDepartment")}</Button>} title={t("addDepartment")} pending={pending} onSubmit={() => { const d = form.validate(); return d ? run("tenant/departments", "POST", { ...d, institutionId: inst.id }) : false; }}>
          <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
            <Field id="dp-code" label={tc("code")} error={form.errors.code} required><Input id="dp-code" name="code" value={form.values.code ?? ""} onChange={(e) => form.set("code", e.target.value)} /></Field>
            <Field id="dp-name" label={tc("name")} error={form.errors.name} required><Input id="dp-name" name="name" value={form.values.name ?? ""} onChange={(e) => form.set("name", e.target.value)} /></Field>
          </div>
          <Field id="dp-bn" label={tc("nameBn")}><Input id="dp-bn" lang="bn" value={form.values.nameBn ?? ""} onChange={(e) => form.set("nameBn", e.target.value)} /></Field>
        </FormDialog>
      )}
    >
      <ul className="divide-y text-sm">
        {inst.departments.map((d) => (
          <li key={d.id} className="flex items-center gap-3 px-4 py-2.5">
            <Badge variant="outline" className="font-mono">{d.code}</Badge>
            <span className="flex-1">{d.name}{d.nameBn && <span lang="bn" className="ml-2 text-xs text-muted-foreground">{d.nameBn}</span>}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}
