"use client";

import { useState } from "react";
import { z } from "zod";
import { Check, FileCheck2, Link2, Pencil, ShieldCheck, Upload, UserRoundCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CLASS_OPTIONS, EXISTING_GUARDIAN } from "@/lib/mock/students";
import { cn } from "@/lib/utils";

/* Per-step schemas. In the monorepo these live in a shared package so the
   NestJS API validates exactly the same rules (SRS 6.1 field-level validation). */
const BD_MOBILE = /^01[3-9]\d{8}$/;
const schemas = {
  applicant: z.object({
    nameEn: z.string().trim().min(2, "Enter the applicant’s full name"),
    nameBn: z.string().trim().optional(),
    dob: z
      .string()
      .min(1, "Date of birth is required")
      .refine((d) => {
        const age = (Date.now() - new Date(d).getTime()) / 3.156e10;
        return age >= 4 && age <= 22;
      }, "Applicant must be between 4 and 22 years old"),
    gender: z.enum(["female", "male", "other"], { message: "Select an option" }),
  }),
  guardian: z.object({
    guardianName: z.string().trim().min(2, "Enter the guardian’s name"),
    relation: z.enum(["father", "mother", "legal_guardian", "other"], { message: "Select a relationship" }),
    phone: z.string().regex(BD_MOBILE, "Use an 11-digit Bangladeshi mobile number, e.g. 01712345678"),
  }),
  placement: z.object({
    applyingFor: z.string().min(1, "Choose a class"),
    previousSchool: z.string().trim().optional(),
  }),
  documents: z.object({
    birthCertificate: z.string().min(1, "Birth certificate is required"),
    photo: z.string().min(1, "A recent photo is required"),
    transcript: z.string().optional(),
  }),
} as const;

type StepId = keyof typeof schemas | "review";
const STEPS: { id: StepId; title: string; hint: string }[] = [
  { id: "applicant", title: "Applicant", hint: "Identity & date of birth" },
  { id: "guardian", title: "Guardian", hint: "Primary contact" },
  { id: "placement", title: "Academic placement", hint: "Class & history" },
  { id: "documents", title: "Documents", hint: "Required checklist" },
  { id: "review", title: "Review & submit", hint: "Confirm everything" },
];

type FormData = Record<string, string>;
type Errors = Record<string, string>;

export function AdmissionWizard() {
  const [step, setStep] = useState(0);
  const [data, setData] = useState<FormData>({ applyingFor: "Class 6" });
  const [errors, setErrors] = useState<Errors>({});
  const [guardianLink, setGuardianLink] = useState<"undecided" | "linked" | "new">("undecided");
  const [done, setDone] = useState<Set<number>>(new Set());
  const current = STEPS[step]!;

  const set = (k: string, v: string) => {
    setData((d) => ({ ...d, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: "" }));
    if (k === "phone") setGuardianLink("undecided");
  };

  const validateStep = (i: number) => {
    const id = STEPS[i]!.id;
    if (id === "review") return true;
    const res = schemas[id].safeParse(data);
    if (res.success) {
      setErrors({});
      return true;
    }
    const next: Errors = {};
    for (const issue of res.error.issues) next[String(issue.path[0])] ??= issue.message;
    setErrors(next);
    // Move focus to the first invalid field (SRS 6.1 recovery guidance).
    requestAnimationFrame(() => document.getElementById(`adm-${Object.keys(next)[0]}`)?.focus());
    return false;
  };

  const next = () => {
    if (!validateStep(step)) return;
    if (current.id === "guardian" && data.phone === EXISTING_GUARDIAN.phone && guardianLink === "undecided") {
      setErrors({ phone: "Decide whether to link the existing guardian before continuing" });
      return;
    }
    setDone((d) => new Set(d).add(step));
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
  };

  const field = (id: string, label: string, el: React.ReactNode, hint?: string, required = true) => (
    <div className="space-y-1.5">
      <Label htmlFor={`adm-${id}`}>
        {label} {required && <span className="text-destructive">*</span>}
      </Label>
      {el}
      {errors[id] ? (
        <p id={`adm-${id}-err`} className="text-xs text-destructive" role="alert">
          {errors[id]}
        </p>
      ) : (
        hint && <p className="text-xs text-muted-foreground">{hint}</p>
      )}
    </div>
  );
  const input = (id: string, props: React.ComponentProps<"input"> = {}) => (
    <Input
      id={`adm-${id}`}
      value={data[id] ?? ""}
      onChange={(e) => set(id, e.target.value)}
      aria-invalid={!!errors[id]}
      aria-describedby={errors[id] ? `adm-${id}-err` : undefined}
      className="h-10"
      {...props}
    />
  );
  const select = (id: string, options: [string, string][], placeholder = "Select…") => (
    <Select value={data[id] ?? ""} onValueChange={(v) => set(id, v)}>
      <SelectTrigger id={`adm-${id}`} aria-invalid={!!errors[id]} className="h-10! w-full">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map(([v, l]) => (
          <SelectItem key={v} value={v}>
            {l}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <div className="@container/wizard overflow-hidden rounded-xl border bg-card">
      <div className="grid @3xl/wizard:grid-cols-[15rem_1fr]">
        {/* Stepper: vertical list on wide, compact "Step x of y" + bar on narrow */}
        <nav aria-label="Admission steps" className="border-b bg-surface-muted p-4 @3xl/wizard:border-r @3xl/wizard:border-b-0">
          <p className="mb-2 text-xs font-medium text-muted-foreground @3xl/wizard:hidden">
            Step {step + 1} of {STEPS.length} · {current.title}
          </p>
          <div className="flex gap-1 @3xl/wizard:hidden" aria-hidden>
            {STEPS.map((s, i) => (
              <span key={s.id} className={cn("h-1.5 flex-1 rounded-full", i <= step ? "bg-primary" : "bg-border")} />
            ))}
          </div>
          <ol className="hidden space-y-1 @3xl/wizard:block">
            {STEPS.map((s, i) => {
              const state = i === step ? "current" : done.has(i) ? "done" : "todo";
              return (
                <li key={s.id}>
                  <button
                    disabled={state === "todo"}
                    onClick={() => setStep(i)}
                    aria-current={state === "current" ? "step" : undefined}
                    className={cn(
                      "flex w-full items-start gap-3 rounded-lg px-2 py-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                      state === "current" && "bg-card shadow-sm ring-1 ring-border",
                      state === "todo" && "cursor-default opacity-70",
                    )}
                  >
                    <span
                      className={cn(
                        "flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                        state === "done" && "bg-success text-success-foreground",
                        state === "current" && "bg-primary text-primary-foreground",
                        state === "todo" && "border border-input text-muted-foreground",
                      )}
                    >
                      {state === "done" ? <Check className="size-3.5" /> : i + 1}
                    </span>
                    <span>
                      <span className="block text-sm font-medium">{s.title}</span>
                      <span className="block text-xs text-muted-foreground">{s.hint}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <p className="mt-4 hidden items-center gap-1.5 text-xs text-muted-foreground @3xl/wizard:flex">
            <Check className="size-3 text-success" /> Draft saved to server · 10:42
          </p>
        </nav>

        <form
          className="flex min-h-[26rem] flex-col p-5"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (current.id === "review") {
              toast.success("Application submitted", { description: "Reference ADM-2026-00042 · guardian notified by SMS" });
              setStep(0);
              setDone(new Set());
              setData({ applyingFor: "Class 6" });
              setGuardianLink("undecided");
            } else next();
          }}
        >
          <h3 className="text-lg font-semibold">{current.title}</h3>
          <p className="mb-5 text-sm text-muted-foreground">{current.hint}</p>

          <div className="grid flex-1 content-start gap-4 @xl/wizard:grid-cols-2">
            {current.id === "applicant" && (
              <>
                {field("nameEn", "Full name (English)", input("nameEn", { autoComplete: "off" }), "As written on the birth certificate")}
                {field("nameBn", "পূর্ণ নাম (বাংলা)", input("nameBn", { lang: "bn" }), "Optional — used on Bangla transcripts", false)}
                {field("dob", "Date of birth", input("dob", { type: "date" }))}
                {field("gender", "Gender", select("gender", [["female", "Female"], ["male", "Male"], ["other", "Other / prefer not to say"]]))}
              </>
            )}

            {current.id === "guardian" && (
              <>
                {field("guardianName", "Guardian name", input("guardianName"))}
                {field("relation", "Relationship", select("relation", [["father", "Father"], ["mother", "Mother"], ["legal_guardian", "Legal guardian"], ["other", "Other"]]))}
                {field("phone", "Mobile number", input("phone", { inputMode: "tel", placeholder: "01XXXXXXXXX" }), `Try ${EXISTING_GUARDIAN.phone} to see duplicate detection`)}
                {data.phone === EXISTING_GUARDIAN.phone && (
                  <div className="rounded-lg border border-info/40 bg-info-subtle p-3 text-sm text-info-subtle-foreground @xl/wizard:col-span-2" role="status">
                    <p className="flex items-center gap-2 font-medium">
                      <UserRoundCheck className="size-4" /> A guardian with this number already exists
                    </p>
                    <p className="mt-1">
                      <strong>{EXISTING_GUARDIAN.name}</strong> · guardian of {EXISTING_GUARDIAN.children.join(", ")}. Linking avoids a duplicate record and
                      gives one portal login for both children.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button type="button" size="sm" variant={guardianLink === "linked" ? "default" : "outline"} onClick={() => setGuardianLink("linked")}>
                        <Link2 /> Link existing guardian
                      </Button>
                      <Button type="button" size="sm" variant={guardianLink === "new" ? "secondary" : "ghost"} onClick={() => setGuardianLink("new")}>
                        It’s a different person
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}

            {current.id === "placement" && (
              <>
                {field("applyingFor", "Applying for", select("applyingFor", CLASS_OPTIONS.map((c) => [c, c])))}
                {field("previousSchool", "Previous school", input("previousSchool"), undefined, false)}
              </>
            )}

            {current.id === "documents" && (
              <div className="space-y-2 @xl/wizard:col-span-2">
                {(
                  [
                    ["birthCertificate", "Birth registration certificate", true],
                    ["photo", "Passport-size photo", true],
                    ["transcript", "Previous school transcript", false],
                  ] as const
                ).map(([id, label, required]) => (
                  <div key={id} className={cn("flex items-center gap-3 rounded-lg border p-3", errors[id] && "border-destructive")}>
                    {data[id] ? <FileCheck2 className="size-5 text-success" /> : <Upload className="size-5 text-muted-foreground" />}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">
                        {label} {required && <span className="text-destructive">*</span>}
                      </p>
                      <p className={cn("truncate text-xs", errors[id] ? "text-destructive" : "text-muted-foreground")}>
                        {errors[id] || data[id] || "PDF, JPG or PNG · max 5 MB"}
                      </p>
                    </div>
                    <Button type="button" variant="outline" size="sm" asChild>
                      <label id={`adm-${id}`} tabIndex={0}>
                        {data[id] ? "Replace" : "Upload"}
                        <input type="file" accept=".pdf,.jpg,.jpeg,.png" className="sr-only" onChange={(e) => set(id, e.target.files?.[0]?.name ?? "")} />
                      </label>
                    </Button>
                  </div>
                ))}
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <ShieldCheck className="size-3.5" /> Files are stored privately and malware-scanned before staff can open them (NFR-022).
                </p>
              </div>
            )}

            {current.id === "review" && (
              <div className="space-y-3 @xl/wizard:col-span-2">
                {STEPS.slice(0, 4).map((s, i) => (
                  <div key={s.id} className="rounded-lg border p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <p className="text-sm font-semibold">{s.title}</p>
                      <Button type="button" variant="link" size="xs" onClick={() => setStep(i)}>
                        <Pencil /> Edit
                      </Button>
                    </div>
                    <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-1 text-sm">
                      {Object.keys(schemas[s.id as keyof typeof schemas].shape).map((k) => (
                        <div key={k} className="contents">
                          <dt className="text-muted-foreground">{k}</dt>
                          <dd className="truncate">{data[k] || "—"}</dd>
                        </div>
                      ))}
                      {s.id === "guardian" && guardianLink === "linked" && (
                        <div className="contents">
                          <dt className="text-muted-foreground">record</dt>
                          <dd>Linked to existing guardian {EXISTING_GUARDIAN.name}</dd>
                        </div>
                      )}
                    </dl>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mt-6 flex items-center gap-2 border-t pt-4">
            <Button type="button" variant="outline" disabled={step === 0} onClick={() => setStep((s) => s - 1)}>
              Back
            </Button>
            <Button type="submit" className="ml-auto">
              {current.id === "review" ? "Submit application" : "Continue"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
