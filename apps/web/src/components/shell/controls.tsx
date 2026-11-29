"use client";

import { Check, ChevronsUpDown, Monitor, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import { usePathname, useRouter } from "@/i18n/navigation";
import { useTheme, type ThemePref } from "@/lib/prefs/preferences";
import { useTenantPreview } from "@/lib/tenant/tenant-preview";
import { cn } from "@/lib/utils";

export function LangToggle({ className }: { className?: string }) {
  const t = useTranslations();
  const lang = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  return (
    <div
      role="radiogroup"
      aria-label={t("topbar.language")}
      className={cn("inline-flex h-8 items-center rounded-lg border bg-card p-0.5 text-xs font-semibold", className)}
    >
      {(["bn", "en"] as const).map((l) => (
        <button
          key={l}
          role="radio"
          aria-checked={lang === l}
          disabled={pending}
          onClick={() => startTransition(() => router.replace(`${pathname}${window.location.hash}`, { locale: l, scroll: false }))}
          lang={l}
          className={cn(
            "h-full rounded-md px-2.5 transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
            lang === l ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {l === "bn" ? "বাং" : "EN"}
        </button>
      ))}
    </div>
  );
}

const THEME_ICON = { light: Sun, dark: Moon, system: Monitor } as const;

export function ThemeSwitcher() {
  const { theme, setTheme } = useTheme();
  const t = useTranslations();
  const Icon = THEME_ICON[theme];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`${t("topbar.theme")}: ${t(`theme.${theme}`)}`}>
          <Icon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuLabel>{t("topbar.theme")}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={theme} onValueChange={(v) => setTheme(v as ThemePref)}>
          {(["light", "dark", "system"] as const).map((m) => {
            const I = THEME_ICON[m];
            return (
              <DropdownMenuRadioItem key={m} value={m}>
                <I className="size-4" /> {t(`theme.${m}`)}
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export const ACADEMIC_YEARS = [
  { id: "2026-27", start: 2026, current: true },
  { id: "2025-26", start: 2025, current: false },
  { id: "2024-25", start: 2024, current: false },
];

export function AcademicYearSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t, fmt } = useTenantPreview();
  const label = (start: number) =>
    `${fmt.number(start, "text", { useGrouping: false })}–${fmt.number((start + 1) % 100, "text", { minimumIntegerDigits: 2 })}`;
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger size="sm" aria-label={t("topbar.academicYear")} className="w-auto min-w-36 gap-2">
        <span className="text-muted-foreground">{t("topbar.academicYear")}</span>
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        {ACADEMIC_YEARS.map((y) => (
          <SelectItem key={y.id} value={y.id}>
            {label(y.start)}
            {y.current && <span className="ml-1 text-xs text-success">●</span>}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

interface SwitchOption {
  id: string;
  label: string;
  sub?: string;
}

/** Shared trigger for Tenant and Institution/Campus switchers. */
export function ContextSwitcher({
  label,
  options,
  value,
  onChange,
  icon,
}: {
  label: string;
  options: SwitchOption[];
  value: string;
  onChange: (id: string) => void;
  icon?: React.ReactNode;
}) {
  const current = options.find((o) => o.id === value) ?? options[0]!;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="max-w-48 min-w-0 justify-start gap-2 px-2" aria-label={`${label}: ${current.label}`}>
          {icon}
          <span className="truncate font-medium">{current.label}</span>
          <ChevronsUpDown className="ml-auto size-3.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>{label}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {options.map((o) => (
          <DropdownMenuItem key={o.id} onSelect={() => onChange(o.id)} className="items-start">
            <Check className={cn("mt-0.5 size-4", o.id === value ? "opacity-100" : "opacity-0")} />
            <span className="flex flex-col">
              <span>{o.label}</span>
              {o.sub && <span className="text-xs text-muted-foreground">{o.sub}</span>}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
