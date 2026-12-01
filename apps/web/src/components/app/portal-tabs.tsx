"use client";

import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { APP_NAV } from "./nav";

/** Mobile-first bottom tab bar for students & guardians (hidden on large screens). */
export function PortalTabs() {
  const t = useTranslations();
  const pathname = usePathname();
  const items = APP_NAV.find((g) => g.key === "group.portal")!.items.filter((i) => i.key !== "nav.portalNotices" && i.key !== "nav.portalAccount");
  return (
    <nav aria-label="Portal" className="fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 backdrop-blur lg:hidden print:hidden">
      <ul className="mx-auto grid max-w-lg grid-cols-5">
        {items.map((i) => {
          const active = i.href === "/portal" ? pathname === "/portal" : pathname.startsWith(i.href);
          return (
            <li key={i.href}>
              <Link
                href={i.href}
                aria-current={active ? "page" : undefined}
                className={cn("flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium", active ? "text-primary" : "text-muted-foreground")}
              >
                <i.icon className="size-5" />
                <span className="truncate">{t(i.key)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
