import "server-only";
import { cookies, headers } from "next/headers";
import type { SessionResponse } from "@shikkhadesk/shared";

/**
 * Browser ↔ Next.js: httpOnly cookies only — JavaScript never sees a token (XSS can't
 * exfiltrate sessions). Next.js ↔ API: Bearer access token + rotating refresh token.
 */
export const ACCESS_COOKIE = "sd_at";
export const REFRESH_COOKIE = "sd_rt";

const API_URL = process.env.API_URL ?? (process.env.NODE_ENV === "production" ? "" : "http://localhost:4000/api/v1");
/** Shared with the API: authenticates the visitor IP we forward (rate limits, audit log). */
const BFF_SHARED_SECRET = process.env.BFF_SHARED_SECRET;

/** The visitor's IP as seen by our host (Vercel and most proxies set x-real-ip / x-forwarded-for). */
async function visitorHeaders(): Promise<Record<string, string>> {
  if (!BFF_SHARED_SECRET) return {};
  try {
    const h = await headers();
    const ip = h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim();
    return ip ? { "x-sd-client-ip": ip, "x-sd-bff-secret": BFF_SHARED_SECRET } : {};
  } catch {
    return {}; // outside a request (build time)
  }
}
const secure = process.env.NODE_ENV === "production";

export interface ApiResult {
  status: number;
  body: unknown;
  contentType: string;
  contentDisposition?: string | null;
}

export async function callApi(path: string, init: { method?: string; body?: BodyInit | null; token?: string; headers?: Record<string, string> } = {}): Promise<ApiResult> {
  if (!API_URL) throw new Error("API_URL is not configured (e.g. https://api.example.com/api/v1)");
  const res = await fetch(`${API_URL}${path}`, {
    method: init.method ?? "GET",
    body: init.body,
    headers: {
      ...(await visitorHeaders()),
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
      ...init.headers,
    },
    cache: "no-store",
  });
  const contentType = res.headers.get("content-type") ?? "";
  // JSON → parsed; text (CSV, HTML errors) → string; anything else (PDF) → raw bytes, untouched.
  const body =
    res.status === 204 ? null
    : contentType.includes("application/json") ? await res.json()
    : contentType.startsWith("text/") ? await res.text()
    : await res.arrayBuffer();
  return { status: res.status, body, contentType, contentDisposition: res.headers.get("content-disposition") };
}

export async function storeSession(s: Pick<SessionResponse, "accessToken" | "accessTokenExpiresAt" | "refreshToken" | "refreshTokenExpiresAt">) {
  const jar = await cookies();
  const base = { httpOnly: true, secure, sameSite: "lax" as const, path: "/" };
  jar.set(ACCESS_COOKIE, s.accessToken, { ...base, expires: new Date(s.accessTokenExpiresAt) });
  jar.set(REFRESH_COOKIE, s.refreshToken, { ...base, expires: new Date(s.refreshTokenExpiresAt) });
}

export async function clearSession() {
  const jar = await cookies();
  jar.delete(ACCESS_COOKIE);
  jar.delete(REFRESH_COOKIE);
}

/** Strips tokens before anything is sent to the browser. */
export function publicSession(s: SessionResponse) {
  const { accessToken: _a, refreshToken: _r, accessTokenExpiresAt: _ae, refreshTokenExpiresAt: _re, ...rest } = s;
  return rest;
}

const refreshing = new Map<string, Promise<boolean>>();

/** Rotates the refresh token once per concurrent burst; returns false if the session is over. */
export async function refreshSession(): Promise<boolean> {
  const jar = await cookies();
  const rt = jar.get(REFRESH_COOKIE)?.value;
  if (!rt) return false;
  const existing = refreshing.get(rt);
  if (existing) return existing;
  const p = (async () => {
    const r = await callApi("/auth/refresh", { method: "POST", body: JSON.stringify({ refreshToken: rt }) });
    if (r.status !== 200) {
      await clearSession();
      return false;
    }
    await storeSession(r.body as SessionResponse);
    return true;
  })();
  refreshing.set(rt, p);
  try {
    return await p;
  } finally {
    setTimeout(() => refreshing.delete(rt), 5_000);
  }
}

/** Calls the API as the signed-in user, refreshing the access token once if it expired. */
export async function callApiAsUser(path: string, init: { method?: string; body?: BodyInit | null; headers?: Record<string, string> } = {}) {
  const jar = await cookies();
  let token = jar.get(ACCESS_COOKIE)?.value;
  if (!token && !(await refreshSession())) return { status: 401, body: { error: { code: "UNAUTHENTICATED", message: "Please sign in.", correlationId: "bff" } }, contentType: "application/json" };
  token = (await cookies()).get(ACCESS_COOKIE)?.value;
  let res = await callApi(path, { ...init, token });
  const code = (res.body as { error?: { code?: string } } | null)?.error?.code;
  if (res.status === 401 && (code === "TOKEN_EXPIRED" || code === "UNAUTHENTICATED") && (await refreshSession())) {
    res = await callApi(path, { ...init, token: (await cookies()).get(ACCESS_COOKIE)?.value });
  }
  if (res.status === 401) await clearSession();
  return res;
}

/** CSRF defence in depth (cookies are already SameSite=Lax): same-origin writes only. */
export function isSameOrigin(req: Request) {
  if (req.method === "GET" || req.method === "HEAD") return true;
  const origin = req.headers.get("origin");
  if (!origin) return false;
  return new URL(origin).host === (req.headers.get("x-forwarded-host") ?? req.headers.get("host"));
}
