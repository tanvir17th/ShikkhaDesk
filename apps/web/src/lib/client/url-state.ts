"use client";

import { useSearchParams } from "next/navigation";
import { useCallback } from "react";
import { usePathname, useRouter } from "@/i18n/navigation";

/** Filters and pagination live in the URL: shareable, reload-safe, back-button friendly. */
export function useUrlState<K extends string>(defaults: Record<K, string>) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const get = (k: K) => params.get(k) ?? defaults[k];
  const set = useCallback(
    (patch: Partial<Record<K, string | null>>, resetPage = true) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(patch) as [K, string | null][]) {
        if (v === null || v === "" || v === defaults[k]) next.delete(k);
        else next.set(k, v);
      }
      if (resetPage && !("page" in patch)) next.delete("page");
      const s = next.toString();
      router.replace(`${pathname}${s ? `?${s}` : ""}`, { scroll: false });
    },
    [params, router, pathname, defaults],
  );
  return { get, set };
}
