import { callApi } from "@/lib/server/session";

/** Public receipt verification relay (no session). Only the minimal, masked API response passes through. */
export async function GET(_req: Request, ctx: { params: Promise<{ code: string }> }) {
  const { code } = await ctx.params;
  if (!/^[A-Za-z0-9]{10,16}$/.test(code)) return Response.json({ found: false }, { status: 200 });
  const res = await callApi(`/public/receipts/${code.toUpperCase()}`);
  return Response.json(res.body, { status: res.status, headers: { "cache-control": "no-store" } });
}
