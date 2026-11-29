"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Bell, Building2, Clock, History, LifeBuoy, Menu, PanelLeftClose, PanelLeftOpen, Search, Shield } from "lucide-react";
import { dark as darkTokens, light as lightTokens, TENANT_OVERRIDABLE_TOKENS } from "@shikkhadesk/ui-tokens";
import { LogoMark, Wordmark } from "@/components/brand/logo";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useTheme } from "@/lib/prefs/preferences";
import { useTenantPreview } from "@/lib/tenant/tenant-preview";
import { cn } from "@/lib/utils";
import { ACADEMIC_YEARS, AcademicYearSelect, ContextSwitcher, LangToggle, ThemeSwitcher } from "./controls";
import { BOTTOM_NAV, navFor, type NavGroup, type Persona } from "./nav-config";

interface AppShellProps {
  persona: Persona;
  activeHref: string;
  children: ReactNode;
  /** Render inside a bounded frame (design-system preview) instead of the viewport. */
  className?: string;
}

/**
 * The single ShikkhaDesk application shell. Layout responds to its OWN width
 * (CSS container queries), so the same component works full-screen, inside a
 * preview frame, or embedded at phone width:
 *   ≥ 64rem  full sidebar (collapsible to rail)
 *   42–64rem icon rail
 *   < 42rem  no sidebar: bottom tab bar (teacher / portal) or drawer (admin / platform)
 */
export function AppShell({ persona, activeHref, children, className }: AppShellProps) {
  const { t, logoUrl, tenantName, multiTenantUser, multiInstitution, lang } = useTenantPreview();
  const { resolved } = useTheme();
  const [collapsed, setCollapsed] = useState(false);
  const [ay, setAy] = useState(ACADEMIC_YEARS[0]!.id);
  const [tenant, setTenant] = useState("udayan");
  const [campus, setCampus] = useState("uhs-main");
  const groups = navFor(persona);
  const bottomNav = BOTTOM_NAV[persona];
  const isPlatform = persona === "platform";
  const pastYear = !isPlatform && !ACADEMIC_YEARS.find((y) => y.id === ay)?.current;

  // The SaaS console never wears tenant branding: pin brand tokens to ShikkhaDesk defaults.
  const platformStyle = isPlatform ? pinDefaultBrand(resolved) : undefined;

  return (
    <div
      style={platformStyle}
      className={cn("@container/shell flex h-full min-h-0 flex-col overflow-hidden bg-background text-foreground", className)}
    >
      {isPlatform && <PlatformStripe />}
      {isPlatform && <SupportSessionBanner />}

      <div className="flex min-h-0 flex-1">
        {/* Sidebar: rail at medium widths, full at large widths unless collapsed. */}
        <aside
          aria-label="Primary"
          className={cn(
            "hidden shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground @2xl/shell:flex",
            collapsed ? "w-16" : "w-16 @5xl/shell:w-64",
          )}
        >
          <div className="flex h-14 items-center gap-2.5 border-b border-sidebar-border px-4">
            {logoUrl && !isPlatform ? (
              // eslint-disable-next-line @next/next/no-img-element -- local object URL preview
              <img src={logoUrl} alt={tenantName} className="size-8 shrink-0 rounded object-contain" />
            ) : (
              <LogoMark className="size-8" />
            )}
            <span className={cn("min-w-0 truncate", collapsed ? "sr-only" : "sr-only @5xl/shell:not-sr-only")}>
              {logoUrl && !isPlatform ? <span className="font-semibold">{tenantName}</span> : <Wordmark />}
            </span>
          </div>
          <SidebarNav groups={groups} activeHref={activeHref} collapsed={collapsed} />
          <div className="mt-auto border-t border-sidebar-border p-2">
            <Button
              variant="ghost"
              size="sm"
              className="hidden w-full justify-start text-sidebar-foreground @5xl/shell:flex"
              onClick={() => setCollapsed((c) => !c)}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
              <span className={cn(collapsed && "sr-only")}>Collapse</span>
            </Button>
            {!isPlatform && logoUrl && (
              <p className={cn("px-2 pt-2 text-[11px] text-muted-foreground", collapsed ? "sr-only" : "sr-only @5xl/shell:not-sr-only")}>
                Powered by ShikkhaDesk
              </p>
            )}
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Topbar */}
          {/* The topbar is its own container: its controls respond to the space left beside the sidebar. */}
          <header className="@container/topbar flex h-14 shrink-0 items-center gap-1.5 border-b bg-card px-2 @2xl/shell:px-4">
            {!bottomNav && (
              <Sheet>
                <SheetTrigger asChild>
                  <Button variant="ghost" size="icon" className="@2xl/shell:hidden" aria-label="Open navigation">
                    <Menu />
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="w-72 bg-sidebar p-0">
                  <SheetHeader className="border-b">
                    <SheetTitle className="flex items-center gap-2">
                      <LogoMark className="size-7" /> <Wordmark />
                    </SheetTitle>
                  </SheetHeader>
                  <SidebarNav groups={groups} activeHref={activeHref} collapsed={false} forceLabels />
                </SheetContent>
              </Sheet>
            )}
            {bottomNav && (
              <span className="flex items-center gap-2 @2xl/shell:hidden">
                {logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={logoUrl} alt={tenantName} className="size-7 rounded object-contain" />
                ) : (
                  <LogoMark className="size-7" />
                )}
              </span>
            )}

            {/* Tenant switcher: only when the user holds memberships in >1 tenant (FR-006). */}
            {!isPlatform && multiTenantUser && (
              <ContextSwitcher
                label={t("topbar.switchTenant")}
                value={tenant}
                onChange={setTenant}
                icon={<Shield className="size-4 text-primary" />}
                options={[
                  { id: "udayan", label: tenantName, sub: "udayan.shikkhadesk.com" },
                  { id: "nmc", label: lang === "bn" ? "নটরডেম মডেল কলেজ" : "Notre Model College", sub: "nmc.shikkhadesk.com" },
                ]}
              />
            )}
            {/* Institution / campus: only when the tenant has >1 institution or campus. */}
            {!isPlatform && persona !== "portal" && multiInstitution && (
              <div className="hidden @2xl/topbar:block">
                <ContextSwitcher
                  label={t("topbar.switchInstitution")}
                  value={campus}
                  onChange={setCampus}
                  icon={<Building2 className="size-4 text-muted-foreground" />}
                  options={[
                    { id: "uhs-main", label: "Udayan High School", sub: "Main campus · Dhanmondi" },
                    { id: "uhs-uttara", label: "Udayan High School", sub: "Uttara branch" },
                    { id: "ucollege", label: "Udayan College", sub: "Main campus" },
                  ]}
                />
              </div>
            )}

            <div className="ml-auto flex items-center gap-1.5">
              <button
                className="hidden h-8 w-64 items-center gap-2 rounded-lg border border-input bg-background px-2.5 text-sm text-muted-foreground transition-colors hover:bg-accent @5xl/topbar:flex"
                aria-label={t("topbar.search")}
              >
                <Search className="size-4" />
                <span className="truncate">{t("topbar.search")}</span>
                <kbd className="ml-auto rounded border bg-muted px-1.5 font-mono text-[10px]">⌘K</kbd>
              </button>
              <Button variant="ghost" size="icon" className="@5xl/topbar:hidden" aria-label={t("topbar.search")}>
                <Search />
              </Button>
              {!isPlatform && (
                <div className="hidden @3xl/topbar:block">
                  <AcademicYearSelect value={ay} onChange={setAy} />
                </div>
              )}
              <LangToggle />
              <div className="hidden @xl/topbar:block">
                <ThemeSwitcher />
              </div>
              <Button variant="ghost" size="icon" className="relative" aria-label={`${t("topbar.notifications")} (3)`}>
                <Bell />
                <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-destructive ring-2 ring-card" />
              </Button>
              <Avatar className="size-8">
                <AvatarFallback className="bg-secondary text-xs font-semibold text-secondary-foreground">
                  {PERSONA_INITIALS[persona]}
                </AvatarFallback>
              </Avatar>
            </div>
          </header>

          {pastYear && (
            <div role="status" className="flex items-center gap-2 border-b bg-info-subtle px-4 py-2 text-sm text-info-subtle-foreground">
              <History className="size-4 shrink-0" />
              {t("banner.pastYear")}
              <Button variant="link" size="sm" className="ml-auto h-auto p-0 text-info-subtle-foreground underline" onClick={() => setAy(ACADEMIC_YEARS[0]!.id)}>
                {ACADEMIC_YEARS[0]!.id}
              </Button>
            </div>
          )}

          <main className="min-h-0 flex-1 overflow-y-auto">{children}</main>

          {bottomNav && (
            <nav aria-label="Primary" className="grid shrink-0 grid-cols-5 border-t bg-card pb-[env(safe-area-inset-bottom)] @2xl/shell:hidden">
              {bottomNav.map((item) => {
                const active = item.href === activeHref;
                return (
                  <a
                    key={item.href}
                    href={`#${item.href}`}
                    onClick={(e) => e.preventDefault()}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium outline-none focus-visible:bg-accent",
                      active ? "text-primary" : "text-muted-foreground",
                    )}
                  >
                    {active && <span className="absolute inset-x-5 top-0 h-0.5 rounded-full bg-primary" />}
                    <item.icon className="size-5" />
                    {t(item.key)}
                    {item.badge && (
                      <span className="absolute top-2 left-1/2 ml-2 rounded-full bg-destructive px-1 text-[10px] leading-4 text-destructive-foreground">
                        {item.badge}
                      </span>
                    )}
                  </a>
                );
              })}
            </nav>
          )}
        </div>
      </div>
    </div>
  );
}

const PERSONA_INITIALS: Record<Persona, string> = {
  platform: "SA",
  admin: "IA",
  accountant: "AC",
  teacher: "RK",
  portal: "FA",
};

function SidebarNav({
  groups,
  activeHref,
  collapsed,
  forceLabels,
}: {
  groups: NavGroup[];
  activeHref: string;
  collapsed: boolean;
  forceLabels?: boolean;
}) {
  const { t } = useTenantPreview();
  const labelCls = forceLabels ? "" : collapsed ? "sr-only" : "sr-only @5xl/shell:not-sr-only";
  return (
    <nav className="flex-1 overflow-y-auto px-2 py-3">
      {groups.map((g) => (
        <div key={g.key} className="mb-3">
          <p className={cn("px-2.5 pb-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase", labelCls)}>
            {t(g.key)}
          </p>
          <ul className="space-y-0.5">
            {g.items.map((item) => {
              const active = item.href === activeHref;
              return (
                <li key={item.href}>
                  <a
                    href={`#${item.href}`}
                    onClick={(e) => e.preventDefault()}
                    title={t(item.key)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "relative flex h-9 items-center gap-3 rounded-lg px-2.5 text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-sidebar-ring/50",
                      active
                        ? "bg-sidebar-accent text-sidebar-accent-foreground"
                        : "text-sidebar-foreground hover:bg-accent hover:text-accent-foreground",
                    )}
                  >
                    {active && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-sidebar-primary" />}
                    <item.icon className="size-[18px] shrink-0" />
                    <span className={cn("truncate", labelCls)}>{t(item.key)}</span>
                    {item.badge && (
                      <span className={cn("ml-auto rounded-full bg-secondary px-1.5 text-[11px] font-semibold text-secondary-foreground num", labelCls)}>
                        {item.badge}
                      </span>
                    )}
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function PlatformStripe() {
  const { t } = useTenantPreview();
  return (
    <div className="flex h-6 shrink-0 items-center gap-2 bg-[#082540] px-4 text-[11px] font-semibold tracking-[0.14em] text-white">
      <Shield className="size-3" /> {t("platform.badge")} · SHIKKHADESK CONSOLE
    </div>
  );
}

/** FR-088: support access is time-bound, purpose-bound and always visible. */
function SupportSessionBanner() {
  const { t } = useTenantPreview();
  const [remaining, setRemaining] = useState(29 * 60 + 12);
  useEffect(() => {
    const id = setInterval(() => setRemaining((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, []);
  const mm = String(Math.floor(remaining / 60)).padStart(2, "0");
  const ss = String(remaining % 60).padStart(2, "0");
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-warning/40 bg-warning-subtle px-4 py-2 text-sm text-warning-subtle-foreground">
      <LifeBuoy className="size-4 shrink-0" />
      <span>
        {t("banner.support")} <strong>Udayan Education Trust</strong> · Ticket #4821 “Fee invoice mismatch”
      </span>
      <span className="flex items-center gap-1 num">
        <Clock className="size-3.5" /> {t("banner.expires")} {mm}:{ss}
      </span>
      <Button size="xs" variant="outline" className="ml-auto border-warning-subtle-foreground/40 bg-transparent">
        {t("banner.end")}
      </Button>
    </div>
  );
}

function pinDefaultBrand(mode: "light" | "dark"): CSSProperties {
  const src = mode === "dark" ? darkTokens : lightTokens;
  return Object.fromEntries(TENANT_OVERRIDABLE_TOKENS.map((k) => [`--${k}`, src[k]])) as CSSProperties;
}
