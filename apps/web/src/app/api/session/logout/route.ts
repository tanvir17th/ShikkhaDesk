import { callApiAsUser, clearSession, isSameOrigin } from "@/lib/server/session";

export async function POST(req: Request) {
  if (!isSameOrigin(req)) return Response.json({ error: { code: "FORBIDDEN", message: "Cross-site request blocked." } }, { status: 403 });
  await callApiAsUser("/auth/logout", { method: "POST" }).catch(() => undefined);
  await clearSession();
  return new Response(null, { status: 204 });
}
