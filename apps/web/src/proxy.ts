import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

const intl = createMiddleware(routing);

/** Areas that need a session. The API still authorises every call; this only avoids a flash. */
const PROTECTED = /^\/(bn|en)\/(select-tenant|dashboard|students|staff|academics|settings|attendance|exams|finance|reports|portal|timetable|admissions|notices|payment|platform|change-password)(\/|$)/;

/** Locale negotiation (URL → NEXT_LOCALE cookie → Accept-Language → bn) + sign-in redirect. */
export default function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (PROTECTED.test(pathname) && !req.cookies.has("sd_rt")) {
    const locale = pathname.split("/")[1];
    const url = new URL(`/${locale}/login`, req.url);
    url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }
  return intl(req);
}

export const config = {
  // Skip API routes, Next internals and files with an extension.
  matcher: "/((?!api|_next|_vercel|.*\\..*).*)",
};
