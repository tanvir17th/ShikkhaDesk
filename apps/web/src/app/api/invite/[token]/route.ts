import type { SessionResponse } from "@shikkhadesk/shared";
import { callApi, isSameOrigin, publicSession, storeSession } from "@/lib/server/session";

/** Public invitation relay (no session yet): preview + accept. On accept, the new session is stored. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const notFound = () => Response.json({ error: { code: "NOT_FOUND", message: "This invitation link isn’t valid." } }, { status: 404 });

export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!TOKEN.test(token)) return notFound();
  const res = await callApi(`/public/invitations/${token}`);
  return Response.json(res.body, { status: res.status, headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!TOKEN.test(token)) return notFound();
  if (!isSameOrigin(req)) return Response.json({ error: { code: "FORBIDDEN", message: "Cross-site request blocked." } }, { status: 403 });
  const res = await callApi(`/public/invitations/${token}/accept`, { method: "POST", body: await req.text() });
  if (res.status !== 200) return Response.json(res.body, { status: res.status });
  const session = res.body as SessionResponse;
  await storeSession(session);
  return Response.json(publicSession(session));
}
