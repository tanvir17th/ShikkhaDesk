import { locale } from "next/root-params";
import { redirect } from "@/i18n/navigation";

// Signed-in users land on their first permitted screen via /login; the proxy guards app routes.
export default async function LocaleHome() {
  redirect({ href: "/dashboard", locale: (await locale()) as "bn" | "en" });
}
