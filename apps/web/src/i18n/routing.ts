import { defineRouting } from "next-intl/routing";

/**
 * Locale lives in the URL (/bn/…, /en/…) so pages render on the server in the right
 * language with no client flash, and links are shareable per language.
 * Bangla is the default for the Bangladesh launch.
 */
export const routing = defineRouting({
  locales: ["bn", "en"],
  defaultLocale: "bn",
  localePrefix: "always",
});

export type AppLocale = (typeof routing.locales)[number];
