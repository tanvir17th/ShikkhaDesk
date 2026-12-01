"use client";

import { useTranslations } from "next-intl";
import { StudentActivateForm } from "@/components/app/student-forms";
import { LogoMark, Wordmark } from "@/components/brand/logo";
import { LangToggle, ThemeSwitcher } from "@/components/shell/controls";
import { Link } from "@/i18n/navigation";

export function Activate() {
  const t = useTranslations("studentLogin");
  return (
    <div className="flex min-h-dvh flex-col">
      <div className="flex items-center justify-between p-4">
        <span className="flex items-center gap-2"><LogoMark className="size-8" /> <Wordmark /></span>
        <span className="flex gap-1.5"><LangToggle /><ThemeSwitcher /></span>
      </div>
      <main className="flex flex-1 items-start justify-center p-6 sm:items-center">
        <div className="w-full max-w-md space-y-5 rounded-2xl border bg-card p-6 shadow-sm">
          <div className="space-y-1">
            <h1 className="text-xl font-semibold">{t("activateTitle")}</h1>
            <p className="text-sm text-muted-foreground">{t("activateHint")}</p>
          </div>
          <StudentActivateForm />
          <p className="text-center text-sm"><Link href="/login?as=student" className="text-primary underline-offset-4 hover:underline">{t("alreadyActive")}</Link></p>
        </div>
      </main>
    </div>
  );
}
