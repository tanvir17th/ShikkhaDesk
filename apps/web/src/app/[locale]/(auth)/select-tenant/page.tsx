"use client";

import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Building2, ChevronRight, ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { homeFor } from "@/components/app/nav";
import { LoadingBlock, toastError } from "@/components/app/page";
import { LogoMark } from "@/components/brand/logo";
import { useRouter } from "@/i18n/navigation";
import { api } from "@/lib/client/api";
import { SessionProvider, useSession } from "@/lib/client/session";

/** FR-006: explicit tenant selection for multi-membership users. */
export default function SelectTenantPage() {
  return (
    <SessionProvider>
      <Picker />
    </SessionProvider>
  );
}

function Picker() {
  const t = useTranslations("auth");
  const { me, isLoading } = useSession();
  const router = useRouter();
  const qc = useQueryClient();

  const platform = !!me?.platformRoles.length;
  // Nothing to pick: platform staff without memberships belong in the console.
  useEffect(() => {
    if (me && platform && !me.memberships.length) router.replace("/platform");
  }, [me, platform, router]);

  const choose = async (tenantId: string) => {
    const res = await fetch("/api/session/switch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tenantId }) });
    if (!res.ok) return toastError((await res.json()).error);
    const fresh = await api<{ permissions: string[] }>("auth/me");
    qc.clear();
    router.replace(homeFor(new Set(fresh.permissions)));
  };

  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-6 p-6">
      <LogoMark className="size-10" />
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">{t("selectTenant")}</h1>
        <p className="prose-text text-sm text-muted-foreground">{t("selectTenantHint")}</p>
      </div>
      {isLoading ? (
        <LoadingBlock rows={3} />
      ) : !me?.memberships.length ? (
        platform ? <LoadingBlock rows={1} /> : <p className="rounded-lg border bg-card p-4 text-sm">{t("noTenants")}</p>
      ) : (
        <ul className="space-y-2">
          {platform && (
            <li>
              <button onClick={() => router.replace("/platform")} className="flex w-full items-center gap-3 rounded-xl border border-primary/40 bg-primary/5 p-4 text-left transition-colors hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
                <span className="flex size-10 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <ShieldCheck className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{t("platformConsole")}</span>
                  <span className="block truncate text-xs text-muted-foreground">{t("platformConsoleHint")}</span>
                </span>
                <ChevronRight className="size-4 text-muted-foreground" />
              </button>
            </li>
          )}
          {me.memberships.map((m) => (
            <li key={m.tenantId}>
              <button onClick={() => choose(m.tenantId)} className="flex w-full items-center gap-3 rounded-xl border bg-card p-4 text-left transition-colors hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
                <span className="flex size-10 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                  <Building2 className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{m.tenantName}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {m.tenantSlug}.shikkhadesk.com · {m.roles.map((r) => r.roleKey.replaceAll("_", " ").toLowerCase()).join(", ")}
                  </span>
                </span>
                <ChevronRight className="size-4 text-muted-foreground" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
