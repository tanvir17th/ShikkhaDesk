"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { studentActivateSchema, studentLoginSchema, type SessionResponse } from "@shikkhadesk/shared";
import { Field } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Link } from "@/i18n/navigation";
import { rememberedSchool, rememberSchool } from "@/lib/client/student-login";

type Key = "fullName" | "studentId" | "school" | "password" | "confirm";
type Session = Omit<SessionResponse, "accessToken" | "refreshToken">;

function useStudentForm(needsSchool: boolean) {
  const params = useSearchParams();
  const t = useTranslations("studentLogin");
  const [values, setValues] = useState<Record<Key, string>>({ fullName: "", studentId: "", school: "", password: "", confirm: "" });
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const fromUrl = params.get("school") ?? "";
  useEffect(() => {
    // Browser storage exists only after hydration.
    if (needsSchool) setValues((v) => ({ ...v, school: v.school || fromUrl || rememberedSchool() })); // eslint-disable-line react-hooks/set-state-in-effect
  }, [needsSchool, fromUrl]);

  const post = async (url: string, body: unknown) => {
    setErrors({});
    setError(null);
    setPending(true);
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const b = await r.json().catch(() => null);
      if (!r.ok) {
        const code = b?.error?.code as string | undefined;
        setError(code === "SCHOOL_REQUIRED" ? t("schoolRequired") : code === "INVALID_CREDENTIALS" ? t(url.includes("student-login") ? "wrongLogin" : "noMatch") : code === "RATE_LIMITED" ? t("tooMany") : (b?.error?.message ?? t("failed")));
        if (code === "SCHOOL_REQUIRED") setErrors({ school: t("schoolRequired") });
        return null;
      }
      const s = b as Session;
      rememberSchool(s.memberships.find((m) => m.tenantId === s.activeTenantId)?.tenantSlug);
      return s;
    } catch {
      setError(t("failed"));
      return null;
    } finally {
      setPending(false);
    }
  };
  const field = (k: Key, label: string, o: { type?: string; auto?: string; hint?: string } = {}) => (
    <Field id={`st-${k}`} label={label} hint={o.hint} error={errors[k]}>
      {o.type === "password" ? (
        <PasswordInput id={`st-${k}`} name={k} autoComplete={o.auto} className="h-11" value={values[k]} aria-invalid={!!errors[k]}
          onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))} />
      ) : (
        <Input id={`st-${k}`} name={k} type={o.type ?? "text"} autoComplete={o.auto} autoCapitalize={k === "studentId" ? "characters" : undefined} className="h-11" value={values[k]} aria-invalid={!!errors[k]}
          onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))} />
      )}
    </Field>
  );
  const alert = error && <p role="alert" className="rounded-lg bg-destructive-subtle px-3 py-2 text-sm text-destructive-subtle-foreground">{error}</p>;
  return { values, setErrors, post, pending, field, alert };
}

/** FR-001: students sign in with their Student ID and password only. */
export function StudentLoginForm({ onSignedIn }: { onSignedIn: (s: Session) => Promise<unknown> }) {
  const t = useTranslations("studentLogin");
  const ta = useTranslations("auth");
  const f = useStudentForm(true);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const { studentId, school, password } = f.values;
    const r = studentLoginSchema.safeParse({ studentId, school, password });
    if (!r.success) {
      const errors = localErrors(r.error.issues, t);
      return f.setErrors({ ...errors, ...(errors.password ? { password: t("invalid.passwordRequired") } : {}) });
    }
    const s = await f.post("/api/session/student-login", r.data);
    if (s) await onSignedIn(s);
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {f.alert}
      {f.field("studentId", t("studentId"), { auto: "username", hint: t("studentIdHint") })}
      {f.field("school", t("school"), { hint: t("schoolHint") })}
      {f.field("password", ta("password"), { type: "password", auto: "current-password" })}
      <Button type="submit" size="touch" className="w-full" disabled={f.pending}>{f.pending && <Loader2 className="animate-spin" />} {ta(f.pending ? "signingIn" : "signIn")}</Button>
      <p className="text-center text-sm text-muted-foreground">{t("firstTime")} <Link href="/activate" className="font-medium text-primary underline-offset-4 hover:underline">{t("activateTitle")}</Link></p>
    </form>
  );
}

/** FR-002 / FR-025: Full Name + Student ID + new password — by invitation link, or directly. */
export function StudentActivateForm({ token }: { token?: string }) {
  const t = useTranslations("studentLogin");
  const ta = useTranslations("auth");
  const lang = useLocale();
  const f = useStudentForm(!token);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const { confirm, school, ...v } = f.values;
    const r = studentActivateSchema.safeParse({ ...v, ...(token ? {} : { school }) });
    const errors = r.success ? {} : localErrors(r.error.issues, t);
    if (confirm !== v.password) errors.confirm = ta("passwordMismatch");
    if (!r.success || errors.confirm) return f.setErrors(errors);
    const s = await f.post(token ? `/api/invite/${token}` : "/api/session/activate", token ? { mode: "student", ...r.data } : r.data);
    // Full navigation: the new session cookies apply to every request from here on.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    if (s) window.location.assign(`/${lang}/portal`);
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {f.alert}
      {f.field("fullName", t("fullName"), { auto: "name", hint: t("fullNameHint") })}
      {f.field("studentId", t("studentId"), { auto: "username", hint: t("studentIdHint") })}
      {!token && f.field("school", t("school"), { hint: t("schoolHint") })}
      {f.field("password", t("choosePassword"), { type: "password", auto: "new-password", hint: t("passwordHint") })}
      {f.field("confirm", t("confirmPassword"), { type: "password", auto: "new-password" })}
      <Button type="submit" size="touch" className="w-full" disabled={f.pending}>{f.pending && <Loader2 className="animate-spin" />} {t("activate")}</Button>
    </form>
  );
}

function localErrors(issues: { path: PropertyKey[] }[], t: ReturnType<typeof useTranslations<"studentLogin">>) {
  const out: Partial<Record<Key, string>> = {};
  for (const i of issues) {
    const k = String(i.path[0]) as "fullName" | "studentId" | "school" | "password";
    out[k] = t(`invalid.${k}`);
  }
  return out;
}
