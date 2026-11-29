import { locale } from "next/root-params";
import { redirect } from "@/i18n/navigation";

// Until the authenticated app shell lands, the locale home is the design-system preview.
export default async function LocaleHome() {
  redirect({ href: "/design-system", locale: (await locale()) as "bn" | "en" });
}
