import { callApi, isSameOrigin } from "@/lib/server/session";

/** Public admission intake relay (no session). Only the three public admission endpoints pass. */
const SLUG = /^[a-z0-9-]{3,40}$/;

export async function GET(req: Request, ctx: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await ctx.params;
  if (!SLUG.test(tenant)) return Response.json({ error: { code: "NOT_FOUND", message: "Not found." } }, { status: 404 });
  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  const path = status
    ? `/public/admissions/${tenant}/status?${new URLSearchParams({ number: url.searchParams.get("number") ?? "", phone: url.searchParams.get("phone") ?? "" })}`
    : `/public/admissions/${tenant}`;
  const res = await callApi(path);
  return Response.json(res.body, { status: res.status, headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request, ctx: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await ctx.params;
  if (!SLUG.test(tenant)) return Response.json({ error: { code: "NOT_FOUND", message: "Not found." } }, { status: 404 });
  if (!isSameOrigin(req)) return Response.json({ error: { code: "FORBIDDEN", message: "Cross-site request blocked." } }, { status: 403 });
  const res = await callApi(`/public/admissions/${tenant}`, { method: "POST", body: await req.text(), headers: { "content-type": "application/json" } });
  return Response.json(res.body, { status: res.status });
}
