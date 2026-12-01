"use client";

import { Suspense, useState, type ReactNode } from "react";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { Check, ChevronsUpDown, KeyRound, LogOut, Menu, Shield, ShieldCheck, UserRound } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { LogoMark, Wordmark } from "@/components/brand/logo";
import { LangToggle, ThemeSwitcher } from "@/components/shell/controls";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { fileUrl } from "@/lib/client/upload";
import { api } from "@/lib/client/api";
import { useInstitutionId, useSession } from "@/lib/client/session";
import { cn } from "@/lib/utils";
import { APP_NAV, PLATFORM_NAV, TEACHER_NAV, allowed, homeFor, isPlatformUser } from "./nav";
import { NotificationBell } from "./notification-bell";
import { PortalTabs } from "./portal-tabs";

/** Production shell: same visual language as the Phase 1 preview, wired to the real session. */
export function AppShell({ children, area = "tenant" }: { children: ReactNode; area?: "tenant" | "platform" }) {
  const { me, isLoading } = useSession();
  const perms = new Set(me?.permissions ?? []);
  // Each href once (portal users and staff both get "Notices").
  const seen = new Set<string>();
  const groups = (area === "platform" ? PLATFORM_NAV : me?.teaching.only && !perms.has("portal.guardian") && !perms.has("finance.read") ? TEACHER_NAV : APP_NAV).map((g) => ({ ...g, items: g.items.filter((i) => allowed(perms, i.permission) && !seen.has(i.href) && seen.add(i.href)) })).filter((g) => g.items.length);
  const portalUser = area === "tenant" && (perms.has("portal.self") || perms.has("portal.guardian"));
  const [open, setOpen] = useState(false);

  // usePathname() is request-time data on dynamic routes → keep it inside Suspense so the
  // rest of the shell stays in the prerendered static shell (Cache Components).
  const nav = (
    <Suspense fallback={<NavSkeleton />}>
      <SidebarNav groups={groups} onNavigate={() => setOpen(false)} loading={isLoading} />
    </Suspense>
  );

  return (
    <div className="flex h-dvh overflow-hidden bg-background print:block print:h-auto print:overflow-visible">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar lg:flex print:hidden" aria-label="Primary">
        <Brand area={area} />
        {nav}
        <p className="border-t border-sidebar-border px-4 py-3 text-[11px] text-muted-foreground">Powered by ShikkhaDesk</p>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col print:block">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-card px-3 lg:px-5 print:hidden">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation">
                <Menu />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-72 bg-sidebar p-0">
              <SheetHeader className="sr-only">
                <SheetTitle>Navigation</SheetTitle>
              </SheetHeader>
              <Brand area={area} />
              {nav}
            </SheetContent>
          </Sheet>
          <TenantSwitcher area={area} />
          <div className="ml-auto flex items-center gap-1.5">
            <Suspense fallback={<div className="h-8 w-[5.5rem] rounded-lg border" />}>
              <LangToggle />
            </Suspense>
            <ThemeSwitcher />
            {area === "tenant" && me?.activeTenantId && <NotificationBell />}
            <UserMenu name={me?.user.fullName} portal={portalUser} />
          </div>
        </header>
        <main className={cn("min-h-0 flex-1 overflow-y-auto print:overflow-visible", portalUser && "pb-16 lg:pb-0 print:pb-0")}>
          <Suspense fallback={<NavSkeleton />}>{children}</Suspense>
        </main>
        {portalUser && (
          <Suspense>
            <PortalTabs />
          </Suspense>
        )}
      </div>
    </div>
  );
}

function Brand({ area }: { area: "tenant" | "platform" }) {
  const t = useTranslations();
  if (area === "platform") {
    return (
      <div className="flex h-14 items-center gap-2.5 border-b border-sidebar-border px-4">
        <LogoMark className="size-8" />
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">ShikkhaDesk</span>
          <span className="block truncate text-[11px] text-muted-foreground">{t("platform.console")}</span>
        </span>
      </div>
    );
  }
  return <TenantBrand />;
}

function TenantBrand() {
  const { institution } = useInstitutionId();
  const { me } = useSession();
  const logo = useQuery({
    queryKey: ["logo", institution?.id],
    enabled: !!institution,
    queryFn: async () => {
      const inst = await api<{ logoFileId: string | null }>(`tenant/institutions/${institution!.id}`);
      return inst.logoFileId ? fileUrl(inst.logoFileId) : null;
    },
    staleTime: 90_000, // presigned URLs live 120 s
  });
  return (
    <div className="flex h-14 items-center gap-2.5 border-b border-sidebar-border px-4">
      {logo.data ? (
        // eslint-disable-next-line @next/next/no-img-element -- short-lived presigned URL
        <img src={logo.data} alt="" className="size-8 shrink-0 rounded object-contain" />
      ) : (
        <LogoMark className="size-8" />
      )}
      <span className="min-w-0 truncate text-sm font-semibold">{me?.activeTenant?.tenantName ?? <Wordmark />}</span>
    </div>
  );
}

function NavSkeleton() {
  return (
    <div className="space-y-2 p-3">
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className="h-8 w-full" />
      ))}
    </div>
  );
}

function SidebarNav({ groups, onNavigate, loading }: { groups: typeof APP_NAV; onNavigate: () => void; loading: boolean }) {
  const t = useTranslations();
  const pathname = usePathname();
  if (loading) return <NavSkeleton />;
  return (
    <nav className="flex-1 overflow-y-auto px-2 py-3">
      {groups.map((g) => (
        <div key={g.key} className="mb-3">
          <p className="px-2.5 pb-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{t(g.key)}</p>
          <ul className="space-y-0.5">
            {g.items.map((item) => {
              // Longest matching href wins, so /portal isn't active on /portal/fees.
              const hrefs = groups.flatMap((x) => x.items.map((i) => i.href));
              const matches = (h: string) => pathname === h || pathname.startsWith(`${h}/`);
              const active = matches(item.href) && !hrefs.some((h) => h !== item.href && h.startsWith(item.href) && matches(h)) && !(item.href === "/students" && pathname.startsWith("/students/import"));
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "relative flex h-9 items-center gap-3 rounded-lg px-2.5 text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                      active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-sidebar-foreground hover:bg-accent hover:text-accent-foreground",
                    )}
                  >
                    {active && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-sidebar-primary" />}
                    <item.icon className="size-[18px] shrink-0" />
                    {t(item.key)}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/**
 * Workspace switcher: the tenants the user belongs to and — for platform staff — the SaaS
 * console. Shown whenever there is somewhere else to go.
 */
function TenantSwitcher({ area }: { area: "tenant" | "platform" }) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const { me } = useSession();
  const qc = useQueryClient();
  if (!me) return null;
  const platform = isPlatformUser(me.permissions);
  if (me.memberships.length < (platform ? 1 : 2)) return null;
  const current = me.memberships.find((m) => m.tenantId === me.activeTenantId);
  const switchTo = async (tenantId: string) => {
    if (tenantId !== me.activeTenantId) {
      const res = await fetch("/api/session/switch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tenantId }) });
      if (!res.ok) return;
    }
    const fresh = await api<{ permissions: string[] }>("auth/me");
    qc.clear();
    // Full navigation on purpose: no cached query, context or component state from the
    // previous workspace can survive into the next one.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/${locale}${homeFor(new Set(fresh.permissions))}`);
  };
  const label = area === "platform" ? t("platform.console") : (current?.tenantName ?? t("auth.selectTenant"));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="max-w-60 gap-2 px-2">
          {area === "platform" ? <ShieldCheck className="size-4 text-primary" /> : <Shield className="size-4 text-primary" />}
          <span className="truncate font-medium">{label}</span>
          <ChevronsUpDown className="size-3.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        {platform && (
          <>
            <DropdownMenuItem onSelect={() => router.push("/platform")}>
              <Check className={cn("size-4", area === "platform" ? "opacity-100" : "opacity-0")} />
              <span className="flex flex-col">
                <span>{t("platform.console")}</span>
                <span className="text-xs text-muted-foreground">{t("platform.consoleHint")}</span>
              </span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuLabel>{t("topbar.switchTenant")}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {me.memberships.map((m) => (
          <DropdownMenuItem key={m.tenantId} onSelect={() => switchTo(m.tenantId)}>
            <Check className={cn("size-4", area === "tenant" && m.tenantId === me.activeTenantId ? "opacity-100" : "opacity-0")} />
            <span className="flex flex-col">
              <span>{m.tenantName}</span>
              <span className="text-xs text-muted-foreground">{m.roles.map((r) => r.roleKey.replaceAll("_", " ").toLowerCase()).join(", ")}</span>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserMenu({ name, portal }: { name?: string; portal?: boolean }) {
  const t = useTranslations();
  const router = useRouter();
  const initials = (name ?? "?").split(" ").map((p) => p[0]).slice(0, 2).join("");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50" aria-label={name}>
          <Avatar className="size-8">
            <AvatarFallback className="bg-secondary text-xs font-semibold text-secondary-foreground">{initials}</AvatarFallback>
          </Avatar>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuLabel className="truncate">{name}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {portal && <DropdownMenuItem onSelect={() => router.push("/portal/account")}><UserRound className="size-4" /> {t("nav.portalAccount")}</DropdownMenuItem>}
        <DropdownMenuItem onSelect={() => router.push("/change-password")}><KeyRound className="size-4" /> {t("auth.changePassword")}</DropdownMenuItem>
        <DropdownMenuItem
          onSelect={async () => {
            await fetch("/api/session/logout", { method: "POST" });
            router.replace("/login");
          }}
        >
          <LogOut className="size-4" /> {t("common.signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
