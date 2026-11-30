import { callApiAsUser, isSameOrigin } from "@/lib/server/session";

/**
 * Backend-for-frontend relay: browser → /api/bff/<path> → API /<path> with the user's
 * token attached server-side. Only tenant/, platform/ and auth/me routes are relayed; the
 * API still decides (platform/* needs platform permissions, never a tenant role).
 */
const ALLOWED = /^(tenant\/|platform\/|auth\/me$|auth\/change-password$)/;

async function handle(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const joined = path.map(encodeURIComponent).join("/");
  if (!ALLOWED.test(joined)) return Response.json({ error: { code: "NOT_FOUND", message: "Not found.", correlationId: "bff" } }, { status: 404 });
  if (!isSameOrigin(req)) return Response.json({ error: { code: "FORBIDDEN", message: "Cross-site request blocked.", correlationId: "bff" } }, { status: 403 });

  const search = new URL(req.url).search;
  const body = req.method === "GET" || req.method === "HEAD" ? null : await req.text();
  const res = await callApiAsUser(`/${joined}${search}`, { method: req.method, body: body || null, headers: { "x-correlation-id": req.headers.get("x-correlation-id") ?? "" } });

  if (res.status === 204) return new Response(null, { status: 204 });
  if (res.contentType.includes("application/json")) return Response.json(res.body, { status: res.status });
  return new Response(res.body as string | ArrayBuffer, {
    status: res.status,
    headers: {
      "content-type": res.contentType,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...(res.contentDisposition ? { "content-disposition": res.contentDisposition } : {}),
    },
  });
}

export { handle as GET, handle as POST, handle as PATCH, handle as PUT, handle as DELETE };
