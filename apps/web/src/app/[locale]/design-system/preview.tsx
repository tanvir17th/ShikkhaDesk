"use client";

import { LogoMark, Wordmark } from "@/components/brand/logo";
import { LangToggle, ThemeSwitcher } from "@/components/shell/controls";
import { Badge } from "@/components/ui/badge";
import { TenantPreviewProvider, useTenantPreview } from "@/lib/tenant/tenant-preview";
import { ColorsSection } from "./_sections/colors";
import { DialogsSection, EntrySection, FormsSection, StatusSection, TablesSection } from "./_sections/patterns";
import { ShellSection } from "./_sections/shell";
import { TenantBrandingSection } from "./_sections/tenant-branding";
import { TypographySection } from "./_sections/typography";

const NAV = [
  ["color", "Color"],
  ["branding", "Branding"],
  ["type", "Type"],
  ["shell", "Shell"],
  ["tables", "Tables"],
  ["entry", "Mark entry"],
  ["forms", "Forms"],
  ["dialogs", "Dialogs"],
  ["status", "Status"],
] as const;

export function DesignSystemPreview() {
  return (
    <TenantPreviewProvider>
      <Header />
      <main className="mx-auto max-w-7xl px-4 sm:px-6">
        <Intro />
        <ColorsSection />
        <TenantBrandingSection />
        <TypographySection />
        <ShellSection />
        <TablesSection />
        <EntrySection />
        <FormsSection />
        <DialogsSection />
        <StatusSection />
        <footer className="border-t py-10 text-sm text-muted-foreground">
          ShikkhaDesk Design System · Phase 1 baseline · tokens from <code className="font-mono">@shikkhadesk/ui-tokens</code>, formatting from{" "}
          <code className="font-mono">@shikkhadesk/locale</code>.
        </footer>
      </main>
    </TenantPreviewProvider>
  );
}

function Header() {
  const { accent } = useTenantPreview();
  return (
    <header className="sticky top-0 z-40 border-b bg-card/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-4 sm:px-6">
        <a href="#top" className="flex items-center gap-2">
          <LogoMark className="size-7" />
          <Wordmark className="hidden sm:inline" />
          <span className="hidden text-sm text-muted-foreground md:inline">/ Design System</span>
        </a>
        {accent && (
          <Badge variant="secondary" className="hidden sm:inline-flex">
            <span className="size-2 rounded-full bg-primary" /> Tenant theme
          </Badge>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          <LangToggle />
          <ThemeSwitcher />
        </div>
      </div>
      <nav aria-label="Sections" className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 pb-2 sm:px-6">
        {NAV.map(([id, label]) => (
          <a key={id} href={`#${id}`} className="shrink-0 rounded-md px-2.5 py-1 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground">
            {label}
          </a>
        ))}
      </nav>
    </header>
  );
}

function Intro() {
  return (
    <div id="top" className="grid gap-8 py-12 md:grid-cols-[1fr_auto] md:items-center">
      <div className="max-w-2xl space-y-3">
        <Badge variant="secondary">v0.1 · Phase 1 baseline</Badge>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Design system & theme preview
        </h1>
        <p className="prose-text text-muted-foreground">
          The interface foundation for ShikkhaDesk: semantic tokens, verified for WCAG 2.1 AA, a tenant white-label contract, a bilingual Bangla/English type
          system, and the shell and component patterns every module will share. Everything here is live — switch theme, language and tenant accent and
          watch it hold.
        </p>
        <p className="prose-text text-muted-foreground" lang="bn">
          শিক্ষাডেস্কের ইন্টারফেসের ভিত্তি — রং, টাইপোগ্রাফি, নেভিগেশন ও উপাদান, বাংলা ও ইংরেজি দুই ভাষাতেই।
        </p>
      </div>
      <LogoMark className="mx-auto h-40 w-auto md:mx-0" />
    </div>
  );
}
