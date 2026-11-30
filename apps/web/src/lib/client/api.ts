"use client";

import type { ApiErrorBody, ErrorCode } from "@shikkhadesk/shared";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | "NETWORK",
    message: string,
    readonly details: { path: string; message: string }[] = [],
    readonly correlationId?: string,
  ) {
    super(message);
  }
  /** Field errors keyed by path, for forms. */
  fieldErrors(): Record<string, string> {
    return Object.fromEntries(this.details.filter((d) => d.path).map((d) => [d.path, d.message]));
  }
}

/** Calls the API through the same-origin BFF. Tokens never reach browser JavaScript. */
export async function api<T>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/bff/${path.replace(/^\//, "")}`, {
      method: init.method ?? "GET",
      headers: init.body !== undefined ? { "content-type": "application/json" } : undefined,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: init.signal,
    });
  } catch {
    throw new ApiError(0, "NETWORK", "You appear to be offline. Check your connection and try again.");
  }
  if (res.status === 204) return undefined as T;
  const isJson = res.headers.get("content-type")?.includes("application/json");
  const body = isJson ? await res.json() : await res.text();
  if (!res.ok) {
    const e = (body as ApiErrorBody | null)?.error;
    if (res.status === 401 && typeof window !== "undefined") {
      const locale = window.location.pathname.split("/")[1] || "bn";
      // Full reload on purpose: drops every cached query from the ended session.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`/${locale}/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
    }
    // The API refuses everything until an administrator-set password is replaced.
    if (e?.code === "PASSWORD_CHANGE_REQUIRED" && typeof window !== "undefined" && !window.location.pathname.endsWith("/change-password")) {
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`/${window.location.pathname.split("/")[1] || "bn"}/change-password`);
    }
    throw new ApiError(res.status, e?.code ?? "INTERNAL", e?.message ?? "Something went wrong.", e?.details, e?.correlationId);
  }
  return body as T;
}

/** Builds a query string, skipping empty values. */
export function qs(params: Record<string, string | number | boolean | undefined | null | string[]>) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0)) continue;
    sp.set(k, Array.isArray(v) ? v.join(",") : String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

/**
 * Downloads a server-generated file (PDF / CSV) through the BFF and saves it. Errors arrive
 * as the normal JSON envelope and are thrown as ApiError, so callers can toast them.
 */
export async function downloadFile(path: string, fallbackName: string) {
  let res: Response;
  try {
    res = await fetch(`/api/bff/${path.replace(/^\//, "")}`);
  } catch {
    throw new ApiError(0, "NETWORK", "You appear to be offline. Check your connection and try again.");
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ApiErrorBody | null;
    throw new ApiError(res.status, body?.error.code ?? "INTERNAL", body?.error.message ?? "Something went wrong.", body?.error.details, body?.error.correlationId);
  }
  const name = /filename="?([^";]+)"?/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? fallbackName;
  saveBlob(await res.blob(), name);
}

/** Opens a (pre-signed) URL as a download without leaving the page. */
export function saveUrl(url: string, name: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  document.body.append(a);
  a.click();
  a.remove();
}

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  saveUrl(url, name);
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
