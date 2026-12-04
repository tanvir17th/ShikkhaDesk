"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2, ShieldCheck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { acceptInvitationSchema } from "@shikkhadesk/shared";
import { LogoMark, Wordmark } from "@/components/brand/logo";
import { StudentActivateForm } from "@/components/app/student-forms";
import { Field } from "@/components/app/page";
import { LangToggle, ThemeSwitcher } from "@/components/shell/controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface Preview {
  status: "VALID" | "EXPIRED" | "USED" | "REVOKED";
  kind: "STUDENT" | "GUARDIAN" | "EMPLOYEE";
  school: string;
  name: string;
  children: string[];
  suggestedIdentifier: string | null;
  expiresAt: string;
}

/**
 * FR-029 / FR-030 public onboarding: the invitation link binds a login (new or existing) to the
 * student / guardian record the school created. The token is the only credential here.
 */
export function AcceptInvite() {
  const t = useTranslations("invites");
  const lang = useLocale();
  const token = useSearchParams().get("token") ?? "";
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
      setLoadError(t("badLink")); // eslint-disable-line react-hooks/set-state-in-effect -- derived from the URL once
      return;
    }
    void fetch(`/api/invite/${token}`).then(async (r) => {
      const body = await r.json().catch(() => null);
      if (r.ok) setPreview(body as Preview);
      else setLoadError(body?.error?.message ?? t("badLink"));
    });
  }, [token, t]);

  return (
    <div className="flex min-h-dvh flex-col">
      <div className="flex items-center justify-between p-4">
        <span className="flex items-center gap-2"><LogoMark className="size-8" /> <Wordmark /></span>
        <span className="flex gap-1.5"><LangToggle /><ThemeSwitcher /></span>
      </div>
      <main className="flex flex-1 items-start justify-center p-6 sm:items-center">
        <div className="w-full max-w-md space-y-5 rounded-2xl border bg-card p-6 shadow-sm">
          {loadError ? (
            <p role="alert" className="rounded-lg bg-destructive-subtle px-3 py-2 text-sm text-destructive-subtle-foreground">{loadError}</p>
          ) : !preview ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> {t("checking")}</p>
          ) : preview.status !== "VALID" ? (
            <div role="alert" className="space-y-2">
              <h1 className="text-xl font-semibold">{t(`dead.${preview.status}`)}</h1>
              <p className="text-sm text-muted-foreground">{t("askSchool", { school: preview.school })}</p>
            </div>
          ) : preview.kind === "STUDENT" ? (
            <AcceptStudent school={preview.school} token={token} />
          ) : (
            <Accept preview={preview} token={token} lang={lang} />
          )}
        </div>
      </main>
    </div>
  );
}

/** Students prove who they are with Full Name + Student ID; no e-mail or mobile. */
function AcceptStudent({ school, token }: { school: string; token: string }) {
  const t = useTranslations("studentLogin");
  return (
    <>
      <div className="space-y-1">
        <p className="flex items-center gap-1.5 text-xs font-medium text-success"><ShieldCheck className="size-4" /> {school}</p>
        <h1 className="text-xl font-semibold">{t("activateTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("activateHint")}</p>
      </div>
      <StudentActivateForm token={token} />
    </>
  );
}

function Accept({ preview, token, lang }: { preview: Preview; token: string; lang: string }) {
  const t = useTranslations("invites");
  const ta = useTranslations("auth");
  const [mode, setMode] = useState<"register" | "signin">("register");
  const [values, setValues] = useState({ fullName: "", identifier: preview.suggestedIdentifier ?? "", password: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const input = mode === "register" ? { mode, ...values } : { mode, identifier: values.identifier, password: values.password };
    const parsed = acceptInvitationSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    setPending(true);
    setError(null);
    try {
      const r = await fetch(`/api/invite/${token}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(parsed.data) });
      const body = await r.json().catch(() => null);
      if (!r.ok) return setError(body?.error?.message ?? t("failed"));
      // Full navigation: the new session cookies apply to every request from here on.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`/${lang}/${preview.kind === "EMPLOYEE" ? "dashboard" : "portal"}`);
    } finally {
      setPending(false);
    }
  };
  const field = (k: "fullName" | "identifier" | "password", label: string, type = "text", autoComplete?: string) => (
    <Field id={`ai-${k}`} label={label} error={errors[k]}>
      {type === "password" ? (
        <PasswordInput id={`ai-${k}`} autoComplete={autoComplete} className="h-11" value={values[k]} aria-invalid={!!errors[k]} onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))} />
      ) : (
        <Input id={`ai-${k}`} type={type} autoComplete={autoComplete} className="h-11" value={values[k]} aria-invalid={!!errors[k]} onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))} />
      )}
    </Field>
  );

  return (
    <>
      <div className="space-y-1">
        <p className="flex items-center gap-1.5 text-xs font-medium text-success"><ShieldCheck className="size-4" /> {preview.school}</p>
        <h1 className="text-xl font-semibold">{t("welcomeGuardian", { name: preview.name })}</h1>
        <p className="text-sm text-muted-foreground">
          {preview.kind === "GUARDIAN" && preview.children.length > 0 ? t("forChildren", { children: preview.children.join(", ") }) : t(preview.kind === "EMPLOYEE" ? "introStaff" : "intro")}
        </p>
      </div>
      {error && <p role="alert" className="rounded-lg bg-destructive-subtle px-3 py-2 text-sm text-destructive-subtle-foreground">{error}</p>}
      <Tabs value={mode} onValueChange={(v) => setMode(v as "register" | "signin")}>
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="register">{t("newAccount")}</TabsTrigger>
          <TabsTrigger value="signin">{t("existingAccount")}</TabsTrigger>
        </TabsList>
        <form onSubmit={submit} noValidate className="mt-4 space-y-4">
          <TabsContent value="register" className="space-y-4">
            {field("fullName", t("fullName"), "text", "name")}
            {field("identifier", ta("identifier"), "text", "username")}
            {field("password", t("newPassword"), "password", "new-password")}
            <p className="text-xs text-muted-foreground">{t("passwordHint")}</p>
          </TabsContent>
          <TabsContent value="signin" className="space-y-4">
            {field("identifier", ta("identifier"), "text", "username")}
            {field("password", ta("password"), "password", "current-password")}
          </TabsContent>
          <Button type="submit" size="touch" className="w-full" disabled={pending}>
            {pending && <Loader2 className="animate-spin" />} {mode === "register" ? t("createAndLink") : t("signInAndLink")}
          </Button>
        </form>
      </Tabs>
    </>
  );
}
