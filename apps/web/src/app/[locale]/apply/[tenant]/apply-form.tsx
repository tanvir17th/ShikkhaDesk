"use client";

import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Search } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Field } from "@/components/app/page";
import { LogoMark, Wordmark } from "@/components/brand/logo";
import { LangToggle, ThemeSwitcher } from "@/components/shell/controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ApplicationFields, cleanApplication } from "../../(app)/admissions/admissions";

interface Options {
  organisation: string;
  institutions: { id: string; code: string; name: string; nameBn: string | null }[];
  years: { id: string; institutionId: string; name: string }[];
  classes: { id: string; institutionId: string; name: string; nameBn: string | null }[];
  campuses: { id: string; institutionId: string; name: string }[];
}

/** FR-034 public online admission form (mobile-first, no sign-in). */
export function ApplyForm({ tenant }: { tenant: string }) {
  const t = useTranslations("apply");
  const ta = useTranslations("admissions");
  const lang = useLocale();
  const q = useQuery({
    queryKey: ["apply", tenant],
    queryFn: async () => {
      const r = await fetch(`/api/apply/${tenant}`);
      if (!r.ok) throw new Error(t("closed"));
      return (await r.json()) as Options;
    },
    retry: false,
  });
  const [inst, setInst] = useState("");
  const [v, setVState] = useState<Record<string, string>>({ guardianRelationship: "FATHER", gender: "FEMALE", website: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState<{ number: string } | null>(null);
  const key = useRef<string | null>(null);
  const institution = q.data?.institutions.find((i) => i.id === inst) ?? q.data?.institutions[0];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!institution) return;
    key.current ??= crypto.randomUUID(); // a retried submit (slow network) never creates a duplicate
    setPending(true);
    setErrors({});
    try {
      const r = await fetch(`/api/apply/${tenant}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...cleanApplication(v), website: v.website ?? "", institutionCode: institution.code, idempotencyKey: key.current }),
      });
      const body = await r.json();
      if (!r.ok) {
        setErrors(Object.fromEntries((body?.error?.details ?? []).map((d: { path: string; message: string }) => [d.path, d.message])));
        setErrors((x) => ({ ...x, _: body?.error?.message ?? "Error" }));
        return;
      }
      setDone({ number: body.number });
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="min-h-dvh bg-background">
      <header className="flex items-center gap-2 border-b bg-card px-4 py-3">
        <LogoMark className="size-7" />
        <Wordmark className="h-4" />
        <span className="ml-auto flex items-center gap-1"><LangToggle /><ThemeSwitcher /></span>
      </header>
      <div className="mx-auto w-full max-w-2xl space-y-6 px-4 py-8">
        {q.isLoading ? null : q.error || !q.data ? (
          <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">{t("closed")}</p>
        ) : done ? (
          <section role="status" className="space-y-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/5 p-6 text-center">
            <CheckCircle2 className="mx-auto size-10 text-emerald-600" />
            <h1 className="text-xl font-semibold">{t("done")}</h1>
            <p className="font-mono text-2xl font-bold tracking-wider">{done.number}</p>
            <p className="text-sm text-muted-foreground">{t("doneHint")}</p>
          </section>
        ) : (
          <>
            <div>
              <p className="text-sm text-muted-foreground">{q.data.organisation}</p>
              <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
              <p className="mt-1 text-sm text-muted-foreground">{t("intro")}</p>
            </div>
            <form noValidate onSubmit={submit} className="space-y-4 rounded-2xl border bg-card p-4 sm:p-6">
              {q.data.institutions.length > 1 && (
                <Field id="ap-inst" label={t("institution")}>
                  <Select value={institution?.id} onValueChange={setInst}>
                    <SelectTrigger id="ap-inst" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>{q.data.institutions.map((i) => <SelectItem key={i.id} value={i.id}>{lang === "bn" && i.nameBn ? i.nameBn : i.name}</SelectItem>)}</SelectContent>
                  </Select>
                </Field>
              )}
              <ApplicationFields
                v={v}
                setV={(p) => {
                  key.current = null;
                  setVState({ ...v, ...p });
                }}
                errors={errors}
                years={q.data.years.filter((y) => y.institutionId === institution?.id)}
                classes={q.data.classes.filter((c) => c.institutionId === institution?.id)}
                campuses={q.data.campuses.filter((c) => c.institutionId === institution?.id)}
              />
              {/* Honeypot: invisible to people, irresistible to bots. */}
              <input tabIndex={-1} autoComplete="off" aria-hidden className="absolute -left-[9999px] h-0 w-0 opacity-0" name="website" value={v.website} onChange={(e) => setVState({ ...v, website: e.target.value })} />
              {errors._ && <p role="alert" className="text-sm text-destructive">{errors._}</p>}
              <Button type="submit" className="w-full" disabled={pending}>{pending ? t("submitting") : t("submit")}</Button>
              <p className="text-center text-xs text-muted-foreground">{t("privacy")}</p>
            </form>
          </>
        )}
        {q.data && <StatusCheck tenant={tenant} statusLabel={(s) => ta(`statuses.${s}` as "statuses.SUBMITTED")} />}
      </div>
    </main>
  );
}

function StatusCheck({ tenant, statusLabel }: { tenant: string; statusLabel: (s: string) => string }) {
  const t = useTranslations("apply");
  const lang = useLocale();
  const [v, setV] = useState({ number: "", phone: "" });
  const [result, setResult] = useState<string | null>(null);
  const check = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await fetch(`/api/apply/${tenant}?${new URLSearchParams({ status: "1", ...v })}`);
    const b = await r.json();
    setResult(
      r.ok && b.found
        ? t("status", { name: b.applicant, klass: lang === "bn" && b.class.nameBn ? b.class.nameBn : b.class.name, status: statusLabel(b.status) })
        : t("notFound"),
    );
  };
  return (
    <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-6">
      <h2 className="font-semibold">{t("checkTitle")}</h2>
      <form onSubmit={check} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <Field id="st-no" label="ADM-…"><Input id="st-no" className="font-mono uppercase" value={v.number} onChange={(e) => setV({ ...v, number: e.target.value })} /></Field>
        <Field id="st-ph" label="01XXXXXXXXX"><Input id="st-ph" inputMode="tel" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} /></Field>
        <Button type="submit" variant="outline"><Search /> {t("check")}</Button>
      </form>
      {result && <p role="status" className="text-sm">{result}</p>}
    </section>
  );
}
