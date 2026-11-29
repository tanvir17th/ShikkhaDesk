"use client";

/**
 * Preview-only tenant context. In production the tenant is resolved on the
 * server from the subdomain + authenticated membership (BR-002); the accent CSS
 * is produced by the same `tenantThemeCss()` and inlined in <head>.
 */
import { createContext, use, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  BD_DEFAULTS,
  createFormatter,
  type DigitSystem,
  type Formatter,
  type Grouping,
  type TenantLocaleConfig,
} from "@shikkhadesk/locale";
import { deriveTenantAccent, tenantThemeCss, type TenantAccentResult } from "@shikkhadesk/ui-tokens";
import { messages, type MessageKey } from "@/lib/i18n/messages";
import { useLang } from "@/lib/prefs/preferences";

interface TenantPreviewState {
  accent: string | null;
  accentResult: TenantAccentResult | null;
  setAccent: (hex: string | null) => void;
  logoUrl: string | null;
  setLogoUrl: (url: string | null) => void;
  tenantName: string;
  subdomain: string;
  setSubdomain: (s: string) => void;
  localeConfig: TenantLocaleConfig;
  setDigits: (ctx: "data" | "text", digits: DigitSystem) => void;
  setGrouping: (g: Grouping) => void;
  /** Topology toggles — switchers auto-hide when there is nothing to switch. */
  multiTenantUser: boolean;
  setMultiTenantUser: (v: boolean) => void;
  multiInstitution: boolean;
  setMultiInstitution: (v: boolean) => void;
  fmt: Formatter;
  t: (key: MessageKey) => string;
  lang: "en" | "bn";
}

const Ctx = createContext<TenantPreviewState | null>(null);

export function TenantPreviewProvider({ children }: { children: ReactNode }) {
  const { lang } = useLang();
  const [accent, setAccentState] = useState<string | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [subdomain, setSubdomain] = useState("udayan");
  const [localeConfig, setLocaleConfig] = useState<TenantLocaleConfig>(BD_DEFAULTS);
  const [multiTenantUser, setMultiTenantUser] = useState(true);
  const [multiInstitution, setMultiInstitution] = useState(true);

  const accentResult = useMemo(() => (accent ? deriveTenantAccent(accent) : null), [accent]);

  // Mirrors what the server will inline in <head> for a branded tenant.
  useEffect(() => {
    const root = document.documentElement;
    let style = document.getElementById("sd-tenant-theme") as HTMLStyleElement | null;
    if (!accentResult) {
      style?.remove();
      delete root.dataset.brand;
      return;
    }
    if (!style) {
      style = document.createElement("style");
      style.id = "sd-tenant-theme";
      document.head.appendChild(style);
    }
    style.textContent = tenantThemeCss(accentResult);
    root.dataset.brand = "tenant";
  }, [accentResult]);

  const value = useMemo<TenantPreviewState>(() => {
    const dict = messages[lang];
    return {
      accent,
      accentResult,
      setAccent: setAccentState,
      logoUrl,
      setLogoUrl,
      tenantName: lang === "bn" ? "উদয়ন বিদ্যালয় ট্রাস্ট" : "Udayan Education Trust",
      subdomain,
      setSubdomain,
      localeConfig,
      setDigits: (ctx, digits) =>
        setLocaleConfig((c) => ({ ...c, digits: { ...c.digits, [ctx]: digits } })),
      setGrouping: (grouping) => setLocaleConfig((c) => ({ ...c, grouping })),
      multiTenantUser,
      setMultiTenantUser,
      multiInstitution,
      setMultiInstitution,
      fmt: createFormatter(lang, localeConfig),
      t: (key) => dict[key] ?? messages.en[key],
      lang,
    };
  }, [accent, accentResult, logoUrl, subdomain, localeConfig, multiTenantUser, multiInstitution, lang]);

  return <Ctx value={value}>{children}</Ctx>;
}

export function useTenantPreview() {
  const ctx = use(Ctx);
  if (!ctx) throw new Error("useTenantPreview must be used inside <TenantPreviewProvider>");
  return ctx;
}
