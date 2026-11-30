"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { isPlatformUser } from "@/components/app/nav";
import { LoadingBlock, PageBody } from "@/components/app/page";
import { useSession } from "@/lib/client/session";

/** Presentation guard only: tenant users get a clear message instead of a wall of 403s. */
export function PlatformGuard({ children }: { children: ReactNode }) {
  const t = useTranslations("platform");
  const { me, isLoading } = useSession();
  if (isLoading || !me) return <PageBody><LoadingBlock rows={6} /></PageBody>;
  if (!isPlatformUser(me.permissions)) {
    return (
      <PageBody>
        <p role="alert" className="rounded-xl border bg-card p-6 text-sm">{t("noAccess")}</p>
      </PageBody>
    );
  }
  return children;
}
