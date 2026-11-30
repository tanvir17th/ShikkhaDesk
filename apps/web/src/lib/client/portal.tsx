"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/app/page";
import { cn } from "@/lib/utils";
import { api } from "./api";

export interface PortalChild {
  id: string; studentNo: string; fullName: string; fullNameBn: string | null; photoFileId: string | null; status: string; self: boolean;
  institution: { name: string; nameBn: string | null };
  enrollment: { rollNo: number | null; class: { name: string; nameBn: string | null }; section: { name: string } } | null;
}

const KEY = "sd.portal.child";
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => e.key === KEY && fn();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", onStorage);
  };
};
const read = () => window.sessionStorage.getItem(KEY);

/** The child a guardian is looking at (per tab), defaulting to the first linked student. */
export function usePortalChild() {
  const me = useQuery({ queryKey: ["portal-me"], queryFn: () => api<{ role: "student" | "guardian"; children: PortalChild[] }>("tenant/portal/me"), staleTime: 5 * 60_000 });
  const stored = useSyncExternalStore(subscribe, read, () => null);
  const children = me.data?.children ?? [];
  const child = children.find((c) => c.id === stored) ?? children[0] ?? null;
  const select = (id: string) => {
    window.sessionStorage.setItem(KEY, id);
    for (const l of listeners) l();
  };
  return { me, children, child, select, role: me.data?.role };
}

export const childName = (lang: string, c: { fullName: string; fullNameBn: string | null }) => (lang === "bn" && c.fullNameBn ? c.fullNameBn : c.fullName);

/** Page frame for portal screens: title, child switcher (guardians with 2+ children), states. */
export function PortalPage({ title, children }: { title: string; children: (child: PortalChild) => ReactNode }) {
  const t = useTranslations("portal");
  const lang = useLocale();
  const { me, children: kids, child, select } = usePortalChild();
  if (me.isLoading) return <LoadingBlock rows={6} />;
  if (me.error) return <ErrorBlock error={me.error} onRetry={() => me.refetch()} />;
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 px-4 pt-5 pb-8">
      <div className="space-y-3">
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {kids.length > 1 && (
          <div role="tablist" aria-label={t("switchChild")} className="flex gap-2 overflow-x-auto pb-1">
            {kids.map((c) => (
              <button
                key={c.id}
                role="tab"
                aria-selected={c.id === child?.id}
                onClick={() => select(c.id)}
                className={cn(
                  "flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  c.id === child?.id ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent",
                )}
              >
                <span className="flex size-6 items-center justify-center rounded-full bg-background/20 text-xs font-semibold">{childName(lang, c).slice(0, 1)}</span>
                <span className="max-w-40 truncate">{childName(lang, c)}</span>
                {c.enrollment && <span className="text-xs opacity-80">{lang === "bn" && c.enrollment.class.nameBn ? c.enrollment.class.nameBn : c.enrollment.class.name}</span>}
              </button>
            ))}
          </div>
        )}
      </div>
      {child ? children(child) : <EmptyBlock>{t("noChildren")}</EmptyBlock>}
    </div>
  );
}
