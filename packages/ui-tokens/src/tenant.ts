/**
 * Tenant white-label accent derivation.
 *
 * Policy (approved Phase 1):
 *  - Tenants may override ONE accent colour (plus logo + subdomain).
 *  - Surfaces, text, borders and status colours (success / warning / destructive)
 *    are NOT overridable, so "Absent" or "Reverse payment" can never be made illegible.
 *  - The accent is adjusted in OKLCH lightness until every pairing it participates
 *    in meets WCAG 2.1 AA in both light and dark mode. Hue is preserved.
 */
import { adjustLightnessUntil, contrastRatio, hexToOklch, normalizeHex, oklchToHex } from "./color.ts";
import { dark, light, type ThemeMode } from "./palette.ts";

/** Tokens a tenant accent is allowed to drive. */
export const TENANT_OVERRIDABLE_TOKENS = [
  "primary",
  "primary-foreground",
  "primary-hover",
  "ring",
  "secondary",
  "secondary-foreground",
  "sidebar-primary",
  "sidebar-primary-foreground",
  "sidebar-accent",
  "sidebar-accent-foreground",
  "sidebar-ring",
  "chart-1",
] as const;

export type TenantTokenName = (typeof TENANT_OVERRIDABLE_TOKENS)[number];
export type TenantTokens = Record<TenantTokenName, string>;

export interface TenantAccentResult {
  input: string;
  light: TenantTokens;
  dark: TenantTokens;
  /** Human-readable notes about automatic adjustments, for the admin UI. */
  adjustments: string[];
}

const AA = 4.5;
const LIGHT_INK = "#FFFFFF";
const DARK_INK = dark["primary-foreground"]; // #04223A

function deriveLight(input: string, notes: string[]): TenantTokens {
  // Primary must carry white text AND read as a link on the page background / cards.
  const { hex: primary, adjusted } = adjustLightnessUntil(
    input,
    "darker",
    (c) =>
      contrastRatio(LIGHT_INK, c) >= AA &&
      contrastRatio(c, light.background) >= AA &&
      contrastRatio(c, light.card) >= AA,
  );
  if (adjusted) {
    notes.push(
      `Light mode: darkened ${input} → ${primary} so white button text and links reach ${AA}:1.`,
    );
  }
  const base = hexToOklch(primary);
  const hover = oklchToHex({ ...base, l: Math.max(0.15, base.l - 0.06) });
  const subtle = oklchToHex({ l: 0.95, c: Math.min(base.c, 0.035), h: base.h });
  const subtleFg = adjustLightnessUntil(primary, "darker", (c) => contrastRatio(c, subtle) >= AA).hex;
  return {
    primary,
    "primary-foreground": LIGHT_INK,
    "primary-hover": hover,
    ring: primary,
    secondary: subtle,
    "secondary-foreground": subtleFg,
    "sidebar-primary": primary,
    "sidebar-primary-foreground": LIGHT_INK,
    "sidebar-accent": subtle,
    "sidebar-accent-foreground": subtleFg,
    "sidebar-ring": primary,
    "chart-1": primary,
  };
}

function deriveDark(input: string, notes: string[]): TenantTokens {
  // In dark mode the accent is a light tint carrying dark ink, readable on every dark surface.
  const { hex: primary, adjusted } = adjustLightnessUntil(
    input,
    "lighter",
    (c) =>
      contrastRatio(c, dark.background) >= AA &&
      contrastRatio(c, dark.card) >= AA &&
      contrastRatio(c, dark["surface-raised"]) >= AA &&
      contrastRatio(DARK_INK, c) >= AA,
  );
  if (adjusted) {
    notes.push(`Dark mode: lightened ${input} → ${primary} for ${AA}:1 on dark surfaces.`);
  }
  const base = hexToOklch(primary);
  const hover = oklchToHex({ ...base, l: Math.min(0.95, base.l + 0.06) });
  const subtle = oklchToHex({ l: 0.3, c: Math.min(base.c, 0.07), h: base.h });
  const subtleFg = adjustLightnessUntil(primary, "lighter", (c) => contrastRatio(c, subtle) >= AA).hex;
  return {
    primary,
    "primary-foreground": DARK_INK,
    "primary-hover": hover,
    ring: primary,
    secondary: subtle,
    "secondary-foreground": subtleFg,
    "sidebar-primary": primary,
    "sidebar-primary-foreground": DARK_INK,
    "sidebar-accent": subtle,
    "sidebar-accent-foreground": subtleFg,
    "sidebar-ring": primary,
    "chart-1": primary,
  };
}

export function deriveTenantAccent(inputHex: string): TenantAccentResult {
  const input = normalizeHex(inputHex);
  if (!input) throw new Error(`Invalid tenant accent colour: ${inputHex}`);
  const adjustments: string[] = [];
  return {
    input,
    light: deriveLight(input, adjustments),
    dark: deriveDark(input, adjustments),
    adjustments,
  };
}

const declarations = (tokens: TenantTokens) =>
  Object.entries(tokens)
    .map(([k, v]) => `  --${k}: ${v};`)
    .join("\n");

/**
 * CSS the server inlines in <head> for a branded tenant (no flash of default theme).
 * Requires `data-brand` on <html>. Nested `.light` / `.dark` scopes are supported.
 */
export function tenantThemeCss(result: TenantAccentResult): string {
  return [
    `:root[data-brand], :root[data-brand] .light {\n${declarations(result.light)}\n}`,
    `:root[data-brand].dark, :root[data-brand] .dark {\n${declarations(result.dark)}\n}`,
    `@media print {\n  :root[data-brand].dark, :root[data-brand] .dark {\n${declarations(result.light)}\n  }\n}`,
  ].join("\n");
}

export function tokensFor(mode: ThemeMode, tenant?: TenantAccentResult) {
  const base = mode === "light" ? light : dark;
  return tenant ? { ...base, ...tenant[mode] } : base;
}
