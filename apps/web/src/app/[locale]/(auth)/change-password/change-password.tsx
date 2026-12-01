"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { ChangePasswordForm } from "@/components/app/change-password-form";
import { homeFor } from "@/components/app/nav";
import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { api } from "@/lib/client/api";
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
  const done = async () => {
    const fresh = await api<Me>("auth/me");
    qc.clear();
    router.replace(fresh.activeTenantId || fresh.platformRoles.length ? homeFor(new Set(fresh.permissions)) : "/select-tenant");
  };
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-5 p-6">
      <LogoMark className="size-10" />
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">{t("changePassword")}</h1>
        <p className="text-sm text-muted-foreground">{t(me?.mustChangePassword ? "mustChangeHint" : "changeHint")}</p>
      </div>
      <ChangePasswordForm onDone={done} />
      <Button type="button" variant="ghost" className="w-full" onClick={() => void fetch("/api/session/logout", { method: "POST" }).then(() => { qc.clear(); router.replace("/login"); })}>{t("signOutInstead")}</Button>
    </main>
  );
}
