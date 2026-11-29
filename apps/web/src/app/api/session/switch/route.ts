import type { SessionResponse } from "@shikkhadesk/shared";
import { callApiAsUser, isSameOrigin, publicSession, storeSession } from "@/lib/server/session";

export async function POST(req: Request) {
  if (!isSameOrigin(req)) return Response.json({ error: { code: "FORBIDDEN", message: "Cross-site request blocked." } }, { status: 403 });
  const res = await callApiAsUser("/auth/switch-tenant", { method: "POST", body: await req.text() });
  if (res.status !== 200) return Response.json(res.body, { status: res.status });
  const session = res.body as SessionResponse;
  await storeSession(session);
  return Response.json(publicSession(session));
}
