"use client";

import { useLocale, useTranslations } from "next-intl";
import { ChangePasswordForm } from "@/components/app/change-password-form";
import { ErrorBlock, LoadingBlock, Section } from "@/components/app/page";
import { childName, usePortalChild } from "@/lib/client/portal";
import { useSession } from "@/lib/client/session";

/** Profile & account settings for students and guardians (FR-002, FR-008). */
export function PortalAccount() {
  const t = useTranslations("studentLogin");
  const ta = useTranslations("auth");
  const lang = useLocale();
  const { me } = useSession();
  const p = usePortalChild();
  if (p.me.isLoading || !me) return <LoadingBlock rows={4} />;
  if (p.me.error) return <ErrorBlock error={p.me.error} onRetry={() => p.me.refetch()} />;
  const self = p.children.find((c) => c.self);
  const rows: [string, string | undefined | null][] = self
    ? [[t("fullName"), childName(lang, self)], [t("studentId"), self.studentNo], [t("school"), me.memberships.find((m) => m.tenantId === me.activeTenantId)?.tenantSlug]]
    : [[t("name"), me.user.fullName], [t("signsInWith"), [me.user.email, me.user.phone].filter(Boolean).join(" · ")]];
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 px-4 pt-5 pb-8">
      <h1 className="text-xl font-semibold tracking-tight">{t("account")}</h1>
      <Section title={t("profile")}>
        <dl className="grid grid-cols-[8rem_1fr] gap-y-1.5 p-4 text-sm">
          {rows.map(([k, v]) => v && <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="font-medium">{v}</dd></div>)}
        </dl>
      </Section>
      <Section title={ta("changePassword")}>
        <div className="max-w-sm p-4">
          <p className="mb-4 text-sm text-muted-foreground">{ta("changeHint")}</p>
          <ChangePasswordForm />
        </div>
      </Section>
    </div>
  );
}
