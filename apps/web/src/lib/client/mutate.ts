"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { toastError } from "@/components/app/page";
import { api, ApiError } from "./api";

/** POST/PATCH/PUT/DELETE + invalidate + toast. Returns true on success (for dialogs). */
export function useApiMutation(invalidate: string[][], onFieldErrors?: (e: Record<string, string>) => void) {
  const qc = useQueryClient();
  const tc = useTranslations("common");
  const m = useMutation({
    mutationFn: ({ path, method, body }: { path: string; method: string; body?: unknown }) => api(path, { method, body }),
    onSuccess: () => {
      toast.success(tc("saved"));
      for (const key of invalidate) void qc.invalidateQueries({ queryKey: key });
    },
    onError: (e) => {
      if (e instanceof ApiError && onFieldErrors) onFieldErrors(e.fieldErrors());
      toastError(e);
    },
  });
  const run = async (path: string, method: string, body?: unknown) => {
    try {
      await m.mutateAsync({ path, method, body });
      return true;
    } catch {
      return false;
    }
  };
  return { run, pending: m.isPending };
}
