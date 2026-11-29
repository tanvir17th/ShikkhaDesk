# ShikkhaDesk

Enterprise multi-tenant School & College Management SaaS (see SRS v1.1.0).

## Workspace

```
apps/
  web/                 Next.js 16 (App Router, Cache Components) + Tailwind v4 + shadcn/ui (Radix)
                       + next-intl (locale in URL: /bn/…, /en/…; Bangla default)
  api/                 NestJS 12 (ESM) modular monolith · Prisma 7 + PostgreSQL 17 · Swagger
packages/
  shared/              Zod schemas, DTO types, enums, roles and the permission catalog
                       (used by API validation, Swagger, web nav and — later — mobile)
  ui-tokens/           Palette, semantic tokens, WCAG contrast math, tenant accent derivation,
                       generated theme.css. Platform-agnostic (web now, React Native later).
  locale/              BN/EN formatting: digit systems by context, lakh/crore grouping,
                       money from integer minor units, institution timezone.
```

## Getting started

```bash
pnpm install
cp apps/api/.env.example apps/api/.env   # then set JWT_ACCESS_SECRET
cp apps/web/.env.example apps/web/.env.local
pnpm db:up                                # Postgres 17 (:5433) + SeaweedFS S3 (:9010) via docker compose
pnpm db:migrate                           # prisma migrate deploy (as schema owner)
pnpm db:seed                              # 2 tenants + sample users; prints logins
pnpm dev                                  # web :3000 (/bn/login) · api :4000/api/v1
```

API docs (non-production only): http://localhost:4000/api/docs

| Command | What it does |
| --- | --- |
| `pnpm build` | shared → tokens → api (prisma generate + nest build) → web |
| `pnpm test` | unit tests + API integration tests (each run creates, migrates, seeds and drops its **own** throwaway database) |
| `pnpm typecheck && pnpm lint` | all packages, including API tests |
| `pnpm --filter @shikkhadesk/api db:reset` | wipe and re-migrate the **dev** DB (run it yourself — Prisma blocks AI agents from resetting databases) |

Seeded logins all use `ShikkhaDesk@2026!` (dev only):

| Login | Tenant | Roles |
| --- | --- | --- |
| superadmin@shikkhadesk.test | — | SAAS_SUPER_ADMIN |
| principal@dhaka-ideal.test | Dhaka Ideal College | TENANT_OWNER |
| admin@dhaka-ideal.test | Dhaka Ideal College | INSTITUTION_ADMIN @ institution |
| mirpur.admin@dhaka-ideal.test | Dhaka Ideal College | CAMPUS_ADMIN @ Mirpur campus |
| rahima.akter@example.test | both tenants | TEACHER + ACADEMIC_COORDINATOR (A), TEACHER (B) |
| headmaster@ctg-model.test | Chattogram Model School | TENANT_OWNER |
| 01911000301 (mobile) | Chattogram Model School | GUARDIAN |

## Phase 3 — institution, academics, staff, students

| Area | Where the rule is enforced |
| --- | --- |
| Academic years / terms never overlap | PostgreSQL `EXCLUDE USING gist` + friendly 409 |
| One subject teacher per section-subject, one class teacher per section, at any date | partial exclusion constraints on `teacher_assignments` |
| Published grading versions are frozen; changes = new version | triggers on `grade_bands` / `grading_scale_versions` |
| Enrollment history is immutable; promotion creates a new row | `enrollments_guard` trigger, composite FK `(tenant, class, section)` |
| Status lifecycle + append-only history | `STUDENT_TRANSITIONS` (shared) + trigger |
| Guardian phone is tenant-unique; siblings share one guardian | unique `(tenant_id, phone)`; API never silently merges |
| CSV import is all-or-nothing | preview stores normalised rows; commit only with zero issues, one transaction |
| Files are private | presigned PUT/GET (5 min / 2 min), server-chosen keys, magic-byte check |
| Sensitive IDs (birth reg., NID) | returned only to `student.manage` holders |

The web app talks to the API only through a same-origin BFF (`/api/bff/*`): sessions live in
httpOnly cookies, tokens never reach browser JavaScript, refresh rotation happens server-side,
and cross-origin writes are rejected. UI strings live in `apps/web/scripts/messages.py`
(EN + BN side by side) → `python3 apps/web/scripts/messages.py` regenerates both catalogs.

System roles (TEACHER, ACCOUNTANT, …) are synced to `@shikkhadesk/shared` on API boot, so a
change to the role matrix reaches every tenant without a data migration.

## Tenant isolation (Phase 2)

Three independent layers — any one of them alone blocks cross-tenant access:

1. **Application:** the tenant comes only from the verified session + an `ACTIVE` membership,
   re-read from the DB on every request. Client-sent tenant ids are ignored. Global guards:
   authenticate → deny-by-default permissions (`@RequirePermissions`, scoped ABAC).
2. **Schema:** every tenant-owned table has `tenant_id`, `UNIQUE (tenant_id, id)` and
   **composite** foreign keys, so a row physically cannot reference another tenant's row;
   `tenant_id` is immutable (trigger).
3. **PostgreSQL RLS:** forced on all tenant tables, keyed on `app.current_tenant_id`, set with
   `set_config(…, is_local => true)` inside each transaction (`TenantDb.run`), so pooled
   connections never carry context over.

Database roles (created by `infra/postgres/init`; create equivalents in managed Postgres):

| Role | Used by | Can |
| --- | --- | --- |
| `shikkhadesk_owner` | migrations, seed | DDL |
| `shikkhadesk_app` | all tenant modules (`TenantDb`) | tenant data under RLS; no password hashes, tokens or audit edits |
| `shikkhadesk_control` | Identity + Platform modules only | bypass RLS for login/refresh and the SaaS console; no DDL |

**Rule for every new tenant-owned table:** `tenant_id` + `UNIQUE (tenant_id, id)` + composite FKs,
immutability trigger, `ENABLE`/`FORCE` RLS with a `tenant_isolation` policy, explicit `GRANT`s.
A test fails if any table with `tenant_id` lacks forced RLS.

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

## Known follow-ups

- Password-reset and invite-acceptance screens (API is ready).
- Malware scanning adapter for uploads (files are marked `NOT_SCANNED` until one exists).
- Section transfers within a year and roll re-numbering tools.
- Redis-backed rate limiting + principal cache before running more than one API instance.
- Email/SMS provider adapters for `NotificationPort` (dev uses an in-memory outbox).
- Replace the placeholder logo SVG (`apps/web/src/components/brand/logo.tsx`) with the official vector.
- Server-side tenant resolution from subdomain → inline `tenantThemeCss()` in `<head>`.
- Prisma 7.10's pg adapter logs a harmless `pg` deprecation warning for nested reads inside transactions (upstream).
- PWA manifest + service worker for the teacher workspace.
