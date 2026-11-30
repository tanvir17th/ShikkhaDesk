import { expect, type Page } from "@playwright/test";
import pg from "pg";

export const PASSWORD = "ShikkhaDesk@2026!";
export const API = process.env.E2E_API_URL ?? "http://localhost:4000";

/** Read-only lookups of seeded data (owner connection; never writes). */
export async function query<T extends Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const client = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL ?? "postgresql://shikkhadesk_owner:shikkhadesk_owner_dev@localhost:5433/shikkhadesk" });
  await client.connect();
  try {
    return (await client.query(sql, params)).rows as T[];
  } finally {
    await client.end();
  }
}

export async function signIn(page: Page, identifier: string, locale: "en" | "bn" = "en") {
  await page.goto(`/${locale}/login`);
  await page.fill("#identifier", identifier);
  await page.fill("#password", PASSWORD);
  await page.click("button[type=submit]");
  await page.waitForURL((u) => !u.pathname.endsWith("/login"));
}

/** API session for test setup (direct to the API, never through the browser). */
export async function apiToken(identifier: string) {
  const r = await fetch(`${API}/api/v1/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ identifier, password: PASSWORD }) });
  if (!r.ok) throw new Error(`login ${identifier}: ${r.status}`);
  return ((await r.json()) as { accessToken: string }).accessToken;
}

export async function apiCall<T>(token: string, path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const r = await fetch(`${API}/api/v1/${path}`, {
    method: init.method ?? "GET",
    headers: { authorization: `Bearer ${token}`, ...(init.body ? { "content-type": "application/json" } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const body = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${path}: ${r.status} ${JSON.stringify(body)}`);
  return body as T;
}

export async function seededGuardian(slug = "dhaka-ideal") {
  const [g] = await query<{ phone: string; children: string[] }>(
    `SELECT g.phone, array_agg(sg.student_id::text) AS children FROM guardians g
       JOIN tenants t ON t.id = g.tenant_id JOIN student_guardians sg ON sg.guardian_id = g.id
      WHERE t.slug = $1 AND g.user_id IS NOT NULL GROUP BY g.phone LIMIT 1`,
    [slug],
  );
  if (!g) throw new Error("seed has no guardian portal login — run pnpm db:seed");
  return g;
}

/** The app's error block (Next's empty route announcer also has role=alert, so filter by text). */
export const expectNotFound = async (page: Page) => {
  await expect(page.getByRole("alert").filter({ hasText: /not found/i })).toBeVisible();
};
