"use client";

import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Link2, Loader2, UserRoundCheck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { z } from "zod";
import {
  bdMobileSchema,
  BLOOD_GROUP,
  createStudentSchema,
  GENDER,
  GUARDIAN_RELATIONSHIP,
  RELIGION,
  studentProfileSchema,
} from "@shikkhadesk/shared";
import { Field, PageBody, PageHeader, toastError } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useRouter } from "@/i18n/navigation";
import { api, ApiError, qs } from "@/lib/client/api";
import { localName, useClasses, useYears } from "@/lib/client/refs";
import { useInstitutionId } from "@/lib/client/session";
import type { GuardianRef } from "@/lib/client/types";
import { useToday } from "@/lib/client/today";
import { cn } from "@/lib/utils";

type Values = Record<string, string>;
const STEPS = ["stepStudent", "stepGuardian", "stepPlacement", "stepReview"] as const;

/** Per-step checks reuse the shared schemas; the final payload is validated by createStudentSchema (same as the API). */
const stepSchemas = [
  studentProfileSchema.pick({ fullName: true, fullNameBn: true, dateOfBirth: true, gender: true, birthRegNo: true, presentAddress: true }).extend({ admissionDate: z.iso.date() }),
  z.object({ guardianPhone: bdMobileSchema, guardianName: z.string().trim().min(2), relationship: z.enum(GUARDIAN_RELATIONSHIP) }),
  z.object({ academicYearId: z.uuid(), classId: z.uuid(), sectionId: z.uuid(), rollNo: z.string().regex(/^\d{0,4}$/, "Numbers only").optional() }),
];

export default function NewStudentPage() {
  const t = useTranslations("students");
  const tc = useTranslations("common");
  const lang = useLocale();
  const router = useRouter();
  const qc = useQueryClient();
  const { institution } = useInstitutionId();
  const years = useYears();
  const classes = useClasses();
  const [step, setStep] = useState(0);
  const today = useToday();
  const [values, setV] = useState<Values>({ gender: "", relationship: "FATHER", status: "ACTIVE" });
  const v: Values = { ...values, admissionDate: values.admissionDate || today };
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [existing, setExisting] = useState<GuardianRef | null>(null);
  const [linkExisting, setLinkExisting] = useState(false);

  const set = (k: string, val: string) => {
    setV((x) => ({ ...x, [k]: val }));
    setErrors(({ [k]: _drop, ...rest }) => rest);
  };
  const yearId = v.academicYearId || years.data?.find((y) => y.isCurrent)?.id || "";
  const sections = useMemo(() => classes.data?.find((c) => c.id === v.classId)?.sections.filter((s) => s.isActive) ?? [], [classes.data, v.classId]);

  const lookup = async () => {
    const phone = bdMobileSchema.safeParse(v.guardianPhone);
    if (!phone.success) return;
    const g = await api<GuardianRef | null>(`tenant/guardians/lookup${qs({ phone: phone.data })}`).catch(() => null);
    setExisting(g);
    setLinkExisting(false);
    if (g) set("guardianName", g.fullName);
  };

  const check = (i: number) => {
    const data = i === 2 ? { ...v, academicYearId: yearId } : v;
    const r = stepSchemas[i]!.safeParse(Object.fromEntries(Object.entries(data).map(([k, x]) => [k, x === "" ? undefined : x])));
    if (r.success) return true;
    const next: Record<string, string> = {};
    for (const issue of r.error.issues) next[String(issue.path[0])] ??= issue.message;
    setErrors(next);
    requestAnimationFrame(() => document.getElementById(`f-${Object.keys(next)[0]}`)?.focus());
    return false;
  };

  const payload = () =>
    createStudentSchema.parse({
      institutionId: institution?.id,
      fullName: v.fullName,
      fullNameBn: v.fullNameBn || null,
      dateOfBirth: v.dateOfBirth,
      gender: v.gender,
      bloodGroup: v.bloodGroup || null,
      religion: v.religion || null,
      birthRegNo: v.birthRegNo || null,
      presentAddress: v.presentAddress || null,
      admissionDate: v.admissionDate,
      studentNo: v.studentNo || undefined,
      status: "ACTIVE",
      guardians: [
        linkExisting && existing
          ? { guardianId: existing.id, relationship: v.relationship, isPrimary: true }
          : { guardian: { fullName: v.guardianName, phone: v.guardianPhone, occupation: v.occupation || null }, relationship: v.relationship, isPrimary: true },
      ],
      emergencyContacts: v.emergencyName ? [{ name: v.emergencyName, relationship: v.emergencyRelation || "Relative", phone: v.emergencyPhone }] : [],
      enrollment: { academicYearId: yearId, classId: v.classId, sectionId: v.sectionId, rollNo: v.rollNo ? Number(v.rollNo) : null },
    });

  const create = useMutation({
    mutationFn: () => api<{ id: string; studentNo: string }>("tenant/students", { method: "POST", body: payload() }),
    onSuccess: (r) => {
      toast.success(t("created", { no: r.studentNo }));
      void qc.invalidateQueries({ queryKey: ["students"] });
      router.replace(`/students/${r.id}`);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === "CONFLICT" && e.details[0]?.path === "guardianId") {
        setStep(1);
        void lookup();
      }
      toastError(e);
    },
  });

  const input = (k: string, label: string, props: React.ComponentProps<"input"> & { hint?: string; required?: boolean } = {}) => {
    const { hint, required, ...rest } = props;
    return (
      <Field id={`f-${k}`} label={label} error={errors[k]} hint={hint} required={required}>
        <Input id={`f-${k}`} name={k} className="h-10" value={v[k] ?? ""} onChange={(e) => set(k, e.target.value)} aria-invalid={!!errors[k]} {...rest} />
      </Field>
    );
  };
  const select = (k: string, label: string, options: [string, string][], required = false, onChange?: (x: string) => void) => (
    <Field id={`f-${k}`} label={label} error={errors[k]} required={required}>
      <Select value={v[k] ?? ""} onValueChange={(x) => (onChange ? onChange(x) : set(k, x))}>
        <SelectTrigger id={`f-${k}`} className="h-10! w-full" aria-invalid={!!errors[k]}>
          <SelectValue placeholder="—" />
        </SelectTrigger>
        <SelectContent>
          {options.map(([val, l]) => (
            <SelectItem key={val} value={val}>
              {l}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );

  const klass = classes.data?.find((c) => c.id === v.classId);
  const section = sections.find((s) => s.id === v.sectionId);

  return (
    <>
      <PageHeader title={t("add")} />
      <PageBody>
        <div className="overflow-hidden rounded-xl border bg-card">
          <ol className="flex border-b bg-surface-muted text-sm" aria-label="Steps">
            {STEPS.map((s, i) => (
              <li key={s} className={cn("flex flex-1 items-center gap-2 px-4 py-3", i === step ? "font-semibold text-foreground" : "text-muted-foreground")} aria-current={i === step ? "step" : undefined}>
                <span className={cn("flex size-6 items-center justify-center rounded-full text-xs", i < step ? "bg-success text-success-foreground" : i === step ? "bg-primary text-primary-foreground" : "border border-input")}>
                  {i < step ? <Check className="size-3.5" /> : i + 1}
                </span>
                <span className="hidden sm:inline">{t(s)}</span>
              </li>
            ))}
          </ol>
          <form
            noValidate
            className="space-y-6 p-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (step < 3) {
                if (check(step)) setStep(step + 1);
              } else create.mutate();
            }}
          >
            {step === 0 && (
              <div className="grid gap-4 md:grid-cols-2">
                {input("fullName", t("fullName"), { required: true, autoComplete: "off" })}
                {input("fullNameBn", t("fullNameBn"), { lang: "bn" })}
                {input("dateOfBirth", t("dob"), { type: "date", required: true })}
                {select("gender", t("gender"), GENDER.map((g) => [g, t(`genders.${g}`)]), true)}
                {select("bloodGroup", t("bloodGroup"), BLOOD_GROUP.map((b) => [b, b]))}
                {select("religion", t("religion"), RELIGION.map((r) => [r, t(`religions.${r}`)]))}
                {input("birthRegNo", t("birthRegNo"), { inputMode: "numeric", maxLength: 17, hint: "17 digits" })}
                {input("admissionDate", t("admissionDate"), { type: "date", required: true })}
                {input("studentNo", t("studentNo"), { hint: t("studentNoHint") })}
                {input("presentAddress", t("presentAddress"))}
              </div>
            )}

            {step === 1 && (
              <div className="grid gap-4 md:grid-cols-2">
                {input("guardianPhone", tc("phone"), { required: true, inputMode: "tel", placeholder: "01XXXXXXXXX", onBlur: lookup })}
                {select("relationship", t("relationship"), GUARDIAN_RELATIONSHIP.map((r) => [r, t(`relationships.${r}`)]), true)}
                {existing && (
                  <div className="rounded-lg border border-info/40 bg-info-subtle p-3 text-sm text-info-subtle-foreground md:col-span-2" role="status">
                    <p className="flex items-center gap-2 font-medium">
                      <UserRoundCheck className="size-4" /> {t("lookupFound", { name: existing.fullName, count: existing.students?.length ?? 0 })}
                    </p>
                    {!!existing.students?.length && <p className="mt-1">{existing.students.map((s) => `${s.student.fullName} (${s.student.studentNo})`).join(", ")}</p>}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button type="button" size="sm" variant={linkExisting ? "default" : "outline"} onClick={() => setLinkExisting(true)}>
                        <Link2 /> {t("linkExisting")}
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => { setExisting(null); set("guardianPhone", ""); }}>
                        {t("differentPerson")}
                      </Button>
                    </div>
                  </div>
                )}
                {!linkExisting && (
                  <>
                    {input("guardianName", `${t("guardian")} · ${tc("name")}`, { required: true })}
                    {input("occupation", t("occupation"))}
                  </>
                )}
                <div className="space-y-3 border-t pt-4 md:col-span-2">
                  <p className="text-sm font-medium">{t("emergency")} <span className="font-normal text-muted-foreground">({tc("optional")})</span></p>
                  <div className="grid gap-4 md:grid-cols-3">
                    {input("emergencyName", tc("name"))}
                    {input("emergencyRelation", t("relationship"))}
                    {input("emergencyPhone", tc("phone"), { inputMode: "tel" })}
                  </div>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="grid gap-4 md:grid-cols-2">
                {select("academicYearId", t("year"), years.data?.map((y) => [y.id, `${y.name}${y.isCurrent ? " ●" : ""}`]) ?? [], true)}
                {select("classId", t("class"), classes.data?.filter((c) => c.isActive).map((c) => [c.id, localName(lang, c)]) ?? [], true, (x) => {
                  set("classId", x);
                  set("sectionId", "");
                })}
                {select("sectionId", t("section"), sections.map((s) => [s.id, `${s.name} · ${s.campus.name}${s.capacity ? ` (${s.capacity})` : ""}`]), true)}
                {input("rollNo", t("roll"), { inputMode: "numeric" })}
              </div>
            )}

            {step === 3 && (
              <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[12rem_1fr]">
                {[
                  [t("fullName"), `${v.fullName}${v.fullNameBn ? ` · ${v.fullNameBn}` : ""}`],
                  [t("dob"), v.dateOfBirth],
                  [t("gender"), v.gender ? t(`genders.${v.gender as "MALE"}`) : ""],
                  [t("admissionDate"), v.admissionDate],
                  [t("guardian"), linkExisting && existing ? t("linkedTo", { name: existing.fullName }) : `${v.guardianName} · ${v.guardianPhone}`],
                  [t("relationship"), t(`relationships.${v.relationship as "FATHER"}`)],
                  [t("placement"), klass ? `${localName(lang, klass)} · ${section?.name ?? ""} · ${t("roll")} ${v.rollNo || "—"}` : ""],
                ].map(([k, val]) => (
                  <div key={k} className="contents">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd>{val}</dd>
                  </div>
                ))}
              </dl>
            )}

            <div className="flex items-center gap-2 border-t pt-4">
              <Button type="button" variant="outline" disabled={step === 0} onClick={() => setStep(step - 1)}>
                {tc("back")}
              </Button>
              <Button type="submit" className="ml-auto" disabled={create.isPending}>
                {create.isPending && <Loader2 className="animate-spin" />}
                {step < 3 ? tc("next") : t("submit")}
              </Button>
            </div>
          </form>
        </div>
      </PageBody>
    </>
  );
}
