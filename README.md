# ShikkhaDesk

Enterprise multi-tenant School & College Management SaaS (see SRS v1.1.0).

## Workspace

```
apps/
  web/                 Next.js 16 (App Router, Cache Components) + Tailwind v4 + shadcn/ui (Radix)
packages/
  ui-tokens/           Palette, semantic tokens, WCAG contrast math, tenant accent derivation,
                       generated theme.css. Platform-agnostic (web now, React Native later).
  locale/              BN/EN formatting: digit systems by context, lakh/crore grouping,
                       money from integer minor units, institution timezone.
```

## Commands

```bash
pnpm install
pnpm dev          # http://localhost:3000 → /design-system
pnpm build        # builds tokens (theme.css) then the web app
pnpm test         # token contrast tests + locale formatting tests
pnpm lint && pnpm typecheck
```

## Phase 1 design decisions (approved)

| Area | Decision |
| --- | --- |
| Color | Navy `#005A9C` = light primary; Sky `#54A8F5` = dark primary (each fails AA in the other mode). All pairings asserted in `packages/ui-tokens/test`. |
| Dark mode | Navy-slate surfaces (`#0B1420` / `#111D2C` / `#182839`), never `#000`. |
| White-label | Logo + one accent + subdomain. Accent auto-adjusted to AA in OKLCH; surfaces/text/status locked. `/platform` never wears tenant branding. |
| Type | Inter + Noto Sans Bengali (+ JetBrains Mono). Bangla line-height 1.7; data cells fixed size. |
| Numerals | Per-tenant. Default: Latin digits in data contexts, Bangla digits in text contexts (Bangla UI). |
| Grouping | Lakh/crore (`12,50,000`) default for BD tenants; tenant-configurable. |
| Shell | Light sidebar w/ navy active state (sky in dark). Container-query responsive: sidebar → rail → bottom tabs / drawer. Nav derived from permissions. |
| Switchers | Tenant switcher only with 2+ memberships; institution/campus switcher only with 2+ institutions/campuses. |
| Density | Compact for admin/accountant/exam controller; comfortable for teacher/student/guardian; user toggle. |
| Mobile | Responsive web / PWA first; tokens reused by React Native + Expo later. |
| Super admin | `/platform` route group, guarded by `SAAS_SUPER_ADMIN`; can move to `admin.` subdomain at the proxy later. |

## Known follow-ups (Phase 2)

- Locale-prefixed, server-rendered i18n (the preview uses a cookie + client dictionary).
- Replace the placeholder logo SVG (`apps/web/src/components/brand/logo.tsx`) with the official vector.
- Server-side tenant resolution from subdomain → inline `tenantThemeCss()` in `<head>`.
- PWA manifest + service worker for the teacher workspace.
