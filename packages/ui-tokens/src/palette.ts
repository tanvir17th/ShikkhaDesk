/**
 * ShikkhaDesk palette — the single source of truth for colour.
 *
 * Logo anchors: Deep Navy #005A9C (brand-700) and Sky Blue #54A8F5 (brand-400).
 * Sky is 2.53:1 on white, so it is NEVER used as text on light surfaces; it
 * becomes the primary in dark mode. Navy is 2.59:1 on dark surfaces, so it is
 * the primary only in light mode.
 *
 * Every text/surface pairing below is asserted against WCAG 2.1 AA in
 * test/contrast.test.ts — change a value and the test tells you if it broke.
 */

export const brand = {
  50: "#EEF6FE",
  100: "#E3F0FD",
  200: "#C3E0FB",
  300: "#93C7F8",
  400: "#54A8F5", // Sky Blue (logo)
  500: "#2B8AE0",
  600: "#0B70BF",
  700: "#005A9C", // Deep Navy (logo)
  800: "#004A80",
  900: "#0B3A63",
  950: "#082540",
} as const;

export type ThemeMode = "light" | "dark";

/** Semantic tokens. Names follow shadcn/ui conventions plus ShikkhaDesk extensions. */
export interface SemanticTokens {
  background: string;
  foreground: string;
  card: string;
  "card-foreground": string;
  popover: string;
  "popover-foreground": string;
  "surface-muted": string;
  "surface-raised": string;
  primary: string;
  "primary-foreground": string;
  "primary-hover": string;
  secondary: string;
  "secondary-foreground": string;
  /** shadcn semantics: subtle hover/selected surface for menus, ghost buttons. */
  accent: string;
  "accent-foreground": string;
  /** Sky Blue brand highlight — fills, chart series, indicators. Not body text. */
  highlight: string;
  "highlight-foreground": string;
  muted: string;
  "muted-foreground": string;
  /** Decorative dividers (not required to meet 3:1). */
  border: string;
  /** Form-control boundaries — must meet 3:1 (WCAG 1.4.11). */
  input: string;
  ring: string;
  success: string;
  "success-foreground": string;
  "success-subtle": string;
  "success-subtle-foreground": string;
  warning: string;
  "warning-foreground": string;
  "warning-subtle": string;
  "warning-subtle-foreground": string;
  destructive: string;
  "destructive-foreground": string;
  "destructive-subtle": string;
  "destructive-subtle-foreground": string;
  info: string;
  "info-foreground": string;
  "info-subtle": string;
  "info-subtle-foreground": string;
  sidebar: string;
  "sidebar-foreground": string;
  "sidebar-primary": string;
  "sidebar-primary-foreground": string;
  "sidebar-accent": string;
  "sidebar-accent-foreground": string;
  "sidebar-border": string;
  "sidebar-ring": string;
  "chart-1": string;
  "chart-2": string;
  "chart-3": string;
  "chart-4": string;
  "chart-5": string;
}

export const light: SemanticTokens = {
  background: "#F7FAFC",
  foreground: "#0B1B2B",
  card: "#FFFFFF",
  "card-foreground": "#0B1B2B",
  popover: "#FFFFFF",
  "popover-foreground": "#0B1B2B",
  "surface-muted": "#EEF3F8",
  "surface-raised": "#FFFFFF",
  primary: brand[700],
  "primary-foreground": "#FFFFFF",
  "primary-hover": brand[800],
  secondary: brand[100],
  "secondary-foreground": brand[800],
  accent: "#E8F1FB",
  "accent-foreground": "#0B1B2B",
  highlight: brand[400],
  "highlight-foreground": "#0B1B2B",
  muted: "#EEF3F8",
  "muted-foreground": "#526173",
  border: "#D5DFEA",
  input: "#7A8CA3",
  ring: brand[500],
  success: "#15803D",
  "success-foreground": "#FFFFFF",
  "success-subtle": "#E7F6EC",
  "success-subtle-foreground": "#166534",
  warning: "#B45309",
  "warning-foreground": "#FFFFFF",
  "warning-subtle": "#FEF4DC",
  "warning-subtle-foreground": "#92400E",
  destructive: "#C42B2B",
  "destructive-foreground": "#FFFFFF",
  "destructive-subtle": "#FDECEC",
  "destructive-subtle-foreground": "#9F1F1F",
  info: brand[600],
  "info-foreground": "#FFFFFF",
  "info-subtle": brand[100],
  "info-subtle-foreground": brand[800],
  sidebar: "#FFFFFF",
  "sidebar-foreground": "#3A4A5C",
  "sidebar-primary": brand[700],
  "sidebar-primary-foreground": "#FFFFFF",
  "sidebar-accent": brand[100],
  "sidebar-accent-foreground": brand[700],
  "sidebar-border": "#D5DFEA",
  "sidebar-ring": brand[500],
  "chart-1": brand[700],
  "chart-2": brand[400],
  "chart-3": "#15803D",
  "chart-4": "#D97706",
  "chart-5": "#7C3AED",
};

export const dark: SemanticTokens = {
  background: "#0B1420",
  foreground: "#E6EDF5",
  card: "#111D2C",
  "card-foreground": "#E6EDF5",
  popover: "#182839",
  "popover-foreground": "#E6EDF5",
  "surface-muted": "#0E1826",
  "surface-raised": "#182839",
  primary: brand[400],
  "primary-foreground": "#04223A",
  "primary-hover": brand[300],
  secondary: "#163250",
  "secondary-foreground": "#BFDDFB",
  accent: "#1B2D42",
  "accent-foreground": "#E6EDF5",
  highlight: brand[400],
  "highlight-foreground": "#04223A",
  muted: "#182839",
  "muted-foreground": "#9AABBF",
  border: "#2A3D53",
  input: "#617A97",
  ring: brand[400],
  success: "#4ADE80",
  "success-foreground": "#052E16",
  "success-subtle": "#0F2A1C",
  "success-subtle-foreground": "#86EFAC",
  warning: "#FBBF24",
  "warning-foreground": "#1A0F00",
  "warning-subtle": "#2E2310",
  "warning-subtle-foreground": "#FCD34D",
  destructive: "#F87171",
  "destructive-foreground": "#2A0707",
  "destructive-subtle": "#3A1518",
  "destructive-subtle-foreground": "#FCA5A5",
  info: "#93C5FD",
  "info-foreground": "#04223A",
  "info-subtle": "#132C46",
  "info-subtle-foreground": "#93C5FD",
  sidebar: "#111D2C",
  "sidebar-foreground": "#B4C2D3",
  "sidebar-primary": brand[400],
  "sidebar-primary-foreground": "#04223A",
  "sidebar-accent": "#163250",
  "sidebar-accent-foreground": brand[400],
  "sidebar-border": "#22344A",
  "sidebar-ring": brand[400],
  "chart-1": brand[400],
  "chart-2": "#93C7F8",
  "chart-3": "#4ADE80",
  "chart-4": "#FBBF24",
  "chart-5": "#C4B5FD",
};

export const themes: Record<ThemeMode, SemanticTokens> = { light, dark };

/** Pairings that must meet a minimum contrast. Used by tests and the preview page. */
export const contrastPairs: ReadonlyArray<{
  fg: keyof SemanticTokens;
  bg: keyof SemanticTokens;
  min: 3 | 4.5;
  use: string;
}> = [
  { fg: "foreground", bg: "background", min: 4.5, use: "Body text" },
  { fg: "foreground", bg: "card", min: 4.5, use: "Card text" },
  { fg: "muted-foreground", bg: "background", min: 4.5, use: "Secondary text" },
  { fg: "muted-foreground", bg: "card", min: 4.5, use: "Secondary text on card" },
  { fg: "muted-foreground", bg: "muted", min: 4.5, use: "Text on muted fill" },
  { fg: "primary-foreground", bg: "primary", min: 4.5, use: "Primary button" },
  { fg: "primary", bg: "background", min: 4.5, use: "Link / primary text" },
  { fg: "primary", bg: "card", min: 4.5, use: "Link on card" },
  { fg: "secondary-foreground", bg: "secondary", min: 4.5, use: "Secondary button" },
  { fg: "accent-foreground", bg: "accent", min: 4.5, use: "Hover / selected item" },
  { fg: "highlight-foreground", bg: "highlight", min: 4.5, use: "Sky fill with text" },
  { fg: "input", bg: "card", min: 3, use: "Input boundary (1.4.11)" },
  { fg: "ring", bg: "background", min: 3, use: "Focus ring (2.4.7)" },
  { fg: "success-foreground", bg: "success", min: 4.5, use: "Success solid" },
  { fg: "success-subtle-foreground", bg: "success-subtle", min: 4.5, use: "Success badge" },
  { fg: "warning-foreground", bg: "warning", min: 4.5, use: "Warning solid" },
  { fg: "warning-subtle-foreground", bg: "warning-subtle", min: 4.5, use: "Warning badge" },
  { fg: "destructive-foreground", bg: "destructive", min: 4.5, use: "Destructive button" },
  { fg: "destructive", bg: "card", min: 4.5, use: "Error text" },
  { fg: "destructive-subtle-foreground", bg: "destructive-subtle", min: 4.5, use: "Error badge" },
  { fg: "info-subtle-foreground", bg: "info-subtle", min: 4.5, use: "Info badge" },
  { fg: "sidebar-foreground", bg: "sidebar", min: 4.5, use: "Sidebar item" },
  { fg: "sidebar-accent-foreground", bg: "sidebar-accent", min: 4.5, use: "Sidebar active item" },
];
