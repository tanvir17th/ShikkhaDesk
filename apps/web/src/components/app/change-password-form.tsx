"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { changePasswordSchema } from "@shikkhadesk/shared";
import { Field } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";
import { api, ApiError } from "@/lib/client/api";
import { useZodForm } from "@/lib/client/form";

/** Current + new + repeat. Other devices are signed out; this session stays. */
export function ChangePasswordForm({ onDone }: { onDone?: () => Promise<void> | void }) {
  const t = useTranslations("auth");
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
      form.setValues({ currentPassword: "", newPassword: "" });
      setRepeat("");
      await onDone?.();
    } catch (err) {
      form.applyServerError(err);
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setPending(false);
    }
  };
  const field = (k: "currentPassword" | "newPassword", auto: string) => (
    <Field id={k} label={t(k)} error={form.errors[k]}>
      <PasswordInput id={k} name={k} autoComplete={auto} className="h-11" value={form.values[k] ?? ""} aria-invalid={!!form.errors[k]} onChange={(e) => form.set(k, e.target.value)} />
    </Field>
  );
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {error && <p role="alert" className="rounded-lg bg-destructive-subtle px-3 py-2 text-sm text-destructive-subtle-foreground">{error}</p>}
      {field("currentPassword", "current-password")}
      {field("newPassword", "new-password")}
      <Field id="repeat" label={t("repeatPassword")} error={mismatch ? t("passwordMismatch") : undefined}>
        <PasswordInput id="repeat" autoComplete="new-password" className="h-11" value={repeat} aria-invalid={mismatch} onChange={(e) => setRepeat(e.target.value)} />
      </Field>
      <Button type="submit" size="touch" className="w-full" disabled={pending || !repeat || mismatch}>{pending && <Loader2 className="animate-spin" />} {t("changePassword")}</Button>
    </form>
  );
}
