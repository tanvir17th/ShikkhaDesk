"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { loginSchema, type SessionResponse } from "@shikkhadesk/shared";
import { LogoMark, Wordmark } from "@/components/brand/logo";
import { homeFor } from "@/components/app/nav";
import { Field } from "@/components/app/page";
import { LangToggle, ThemeSwitcher } from "@/components/shell/controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRouter } from "@/i18n/navigation";
import { useZodForm } from "@/lib/client/form";

/** FR-001: sign in with email or BD mobile number. Errors never reveal account existence. */
export function LoginForm() {
  const t = useTranslations("auth");
  const router = useRouter();
  const params = useSearchParams();
  const form = useZodForm(loginSchema, { identifier: "", password: "" });
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const data = form.validate();
    if (!data) return;
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/session/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
      const body = await res.json();
      if (!res.ok) {
        setError(body?.error?.message ?? "Sign-in failed.");
        form.applyServerError(body);
        return;
      }
      const s = body as Omit<SessionResponse, "accessToken" | "refreshToken">;
      const me = await fetch("/api/bff/auth/me").then((r) => r.json());
      if (me.mustChangePassword) return router.replace("/change-password");
      const next = params.get("next");
      // Platform staff with no school workspace go straight to the SaaS console.
      if (!s.activeTenantId) return router.replace(s.platformRoles.length && !s.memberships.length ? "/platform" : "/select-tenant");
      if (next && /^\/(bn|en)\//.test(next)) return window.location.assign(next);
      router.replace(homeFor(new Set(me.permissions)));
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-[#082540] p-10 text-white lg:flex">
        <div className="flex items-center gap-2.5">
          <LogoMark className="size-9" />
          <span className="text-lg font-semibold">ShikkhaDesk</span>
        </div>
        <div className="space-y-3">
          <p className="text-3xl leading-snug font-semibold">শিক্ষা ব্যবস্থাপনা,<br />সহজ ও নিরাপদ।</p>
          <p className="max-w-md text-sm text-white/80">School & college management for Bangladesh — students, academics, attendance, results and fees in one place.</p>
        </div>
        <p className="text-xs text-white/60">© 2026 ShikkhaDesk</p>
      </div>
      <div className="flex flex-col">
        <div className="flex justify-end gap-1.5 p-4">
          <LangToggle />
          <ThemeSwitcher />
        </div>
        <div className="flex flex-1 items-center justify-center p-6">
          <form onSubmit={onSubmit} noValidate className="w-full max-w-sm space-y-5">
            <div className="space-y-1">
              <div className="mb-4 flex items-center gap-2 lg:hidden">
                <LogoMark className="size-8" /> <Wordmark />
              </div>
              <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
              <p className="prose-text text-sm text-muted-foreground">{t("subtitle")}</p>
            </div>
            {error && (
              <p role="alert" className="rounded-lg bg-destructive-subtle px-3 py-2 text-sm text-destructive-subtle-foreground">
                {error}
              </p>
            )}
            <Field id="identifier" label={t("loginIdentifier")} hint={t("identifierHint")} error={form.errors.identifier}>
              <Input
                id="identifier"
                name="identifier"
                autoComplete="username"
                inputMode="email"
                className="h-11"
                value={form.values.identifier ?? ""}
                onChange={(e) => form.set("identifier", e.target.value)}
                aria-invalid={!!form.errors.identifier}
              />
            </Field>
            <Field id="password" label={t("password")} error={form.errors.password}>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                className="h-11"
                value={form.values.password ?? ""}
                onChange={(e) => form.set("password", e.target.value)}
                aria-invalid={!!form.errors.password}
              />
            </Field>
            <Button type="submit" size="touch" className="w-full" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              {pending ? t("signingIn") : t("signIn")}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
