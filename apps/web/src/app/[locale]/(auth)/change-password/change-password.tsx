"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { changePasswordSchema } from "@shikkhadesk/shared";
import { homeFor } from "@/components/app/nav";
import { Field } from "@/components/app/page";
import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRouter } from "@/i18n/navigation";
import { api, ApiError } from "@/lib/client/api";
import { useZodForm } from "@/lib/client/form";
import { SessionProvider, useSession, type Me } from "@/lib/client/session";

export function ChangePassword() {
  return (
    <SessionProvider>
      <Form />
    </SessionProvider>
  );
}

/** Own password change — voluntary, or forced after an administrator set the password. */
function Form() {
  const t = useTranslations("auth");
  const { me } = useSession();
  const router = useRouter();
  const qc = useQueryClient();
  const form = useZodForm(changePasswordSchema, { currentPassword: "", newPassword: "" });
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const mismatch = !!repeat && repeat !== form.values.newPassword;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const data = form.validate();
    if (!data || repeat !== data.newPassword) return;
    setPending(true);
    setError(null);
    try {
      await api("auth/change-password", { method: "POST", body: data });
      toast.success(t("passwordChanged"));
      const fresh = await api<Me>("auth/me");
      qc.clear();
      router.replace(fresh.activeTenantId || fresh.platformRoles.length ? homeFor(new Set(fresh.permissions)) : "/select-tenant");
    } catch (err) {
      form.applyServerError(err);
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setPending(false);
    }
  };
  const field = (k: "currentPassword" | "newPassword", auto: string) => (
    <Field id={k} label={t(k)} error={form.errors[k]}>
      <Input id={k} name={k} type="password" autoComplete={auto} className="h-11" value={form.values[k] ?? ""} aria-invalid={!!form.errors[k]} onChange={(e) => form.set(k, e.target.value)} />
    </Field>
  );
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-5 p-6">
      <LogoMark className="size-10" />
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">{t("changePassword")}</h1>
        <p className="text-sm text-muted-foreground">{t(me?.mustChangePassword ? "mustChangeHint" : "changeHint")}</p>
      </div>
      {error && <p role="alert" className="rounded-lg bg-destructive-subtle px-3 py-2 text-sm text-destructive-subtle-foreground">{error}</p>}
      <form onSubmit={submit} noValidate className="space-y-4">
        {field("currentPassword", "current-password")}
        {field("newPassword", "new-password")}
        <Field id="repeat" label={t("repeatPassword")} error={mismatch ? t("passwordMismatch") : undefined}>
          <Input id="repeat" type="password" autoComplete="new-password" className="h-11" value={repeat} aria-invalid={mismatch} onChange={(e) => setRepeat(e.target.value)} />
        </Field>
        <Button type="submit" size="touch" className="w-full" disabled={pending || !repeat || mismatch}>{pending && <Loader2 className="animate-spin" />} {t("changePassword")}</Button>
        <Button type="button" variant="ghost" className="w-full" onClick={() => void fetch("/api/session/logout", { method: "POST" }).then(() => { qc.clear(); router.replace("/login"); })}>{t("signOutInstead")}</Button>
      </form>
    </main>
  );
}
