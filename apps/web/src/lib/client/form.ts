"use client";

import { useState } from "react";
import type { z } from "zod";
import { ApiError } from "./api";

/** Minimal schema-driven form state: the SAME Zod schema the API validates with. */
export function useZodForm<S extends z.ZodType<object>>(schema: S, initial: Partial<z.input<S>>) {
  const [values, setValues] = useState<Partial<z.input<S>>>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const set = <K extends keyof z.input<S>>(key: K, value: z.input<S>[K] | undefined) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => {
      if (!e[key as string]) return e;
      const { [key as string]: _drop, ...rest } = e;
      return rest;
    });
  };

  /** Returns parsed data, or null after recording field errors and focusing the first one. */
  const validate = (): z.output<S> | null => {
    const r = schema.safeParse(values);
    if (r.success) {
      setErrors({});
      return r.data;
    }
    const next: Record<string, string> = {};
    for (const issue of r.error.issues) next[issue.path.join(".") || "_"] ??= issue.message;
    setErrors(next);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[name="${Object.keys(next)[0]}"]`)?.focus());
    return null;
  };

  /** Merges server-side field errors (API uses the same paths). */
  const applyServerError = (err: unknown) => {
    if (err instanceof ApiError && err.details.length) setErrors((e) => ({ ...e, ...err.fieldErrors() }));
  };

  return { values, setValues, set, errors, setErrors, validate, applyServerError };
}
