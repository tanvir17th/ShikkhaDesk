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

> Deploying to the cloud (Vercel + Railway/Render + Neon + Upstash + R2)? See **[DEPLOYMENT.md](DEPLOYMENT.md)**.

```bash
pnpm install
cp apps/api/.env.example apps/api/.env   # then set JWT_ACCESS_SECRET
cp apps/web/.env.example apps/web/.env.local
pnpm db:up                                # Postgres 17 (:5433) + SeaweedFS S3 (:9010) + Valkey/BullMQ (:6380) via docker compose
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
| `pnpm e2e` | Playwright browser tests (needs a migrated + seeded DB; reuses running servers — start the API with `THROTTLE_DISABLED=true` or the login limiter trips) |
| `pnpm db:deploy` | production release: create DB roles → migrate → verify grants → demo seed if `SEED_DEMO=true` (never destructive) |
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

## Phase 11 — student logins by Student ID

- **Activation (FR-002/025):** students need no e-mail or mobile. `/activate` (or a student `/accept-invite` link) takes Full Name + Student ID + password; the server matches both against the registered record (English or Bangla name; case and spacing ignored). Failures are audited and capped at 5 per student per 15 minutes; wrong, unknown and throttled look the same.
- **Sign-in (FR-001):** `POST auth/student-login` resolves the Student ID inside one school. The school code (tenant slug) is needed only when the ID is active at several schools; the browser remembers it, and `/login?as=student&school=<slug>` pre-fills it. `users.username` is an opaque `student:<id>` handle, so correcting a Student ID never breaks a login.
- **Passwords (FR-002/008):** self-service under `/portal/account`; administrators with `student.password_reset` (owner, institution admin, campus admin — in scope) set a temporary one from the student profile. Never for a login that outranks them or is used at another school.

## Phase 10 — staff editing, staff logins, teacher workspace

- **Staff lifecycle (FR-038/087):** `PATCH tenant/staff/:id` edits the profile; status has its own endpoint (`POST …/status`, reason required, audited). Suspended / ended employment suspends the login and signs the person out; ended employment also ends assignments. Reactivating never restores a login silently.
- **Staff logins (FR-003/039):** invite link (`/accept-invite`, role fixed at issue) or immediate login with a temporary password. `mustChangePassword` is enforced by the API on every route. Sign-in works with `EMP-00012@school-slug`. Logins are global, so an admin can never adopt an existing login, manage someone who outranks them, or set the password of a login also used at another school or by platform staff.
- **Assignment-bound teachers (FR-033/040/047/055):** a TEACHER grant reaches `student.read`, `attendance.read` and `exam.read` only for currently assigned sections. Enforced in `authz/access-policy.ts`: a check without a section fails closed. Other roles held by the same person keep their own scope.
- **PATCH schemas** use `patchOf()`, never `.partial()` (Zod 4 fills in defaults for absent keys).

## Phase 9 — SaaS platform console (`/platform`, SRS 5.2)

| Item | What shipped |
| --- | --- |
| Routing | Platform staff without a school workspace land on **`/platform`** after login (no more "choose an institution"). Staff who also belong to schools see a **Platform console** entry in the tenant picker and in the top-bar workspace switcher, and can switch both ways. The BFF relays `platform/*`; the API accepts only platform permissions there. |
| Dashboard (§12) | Tenants by status, institutions, active students across tenants, live subscriptions by plan, MRR (paying subscriptions, per currency), open SaaS invoices, trials ending in 14 days, pending support requests, recent platform events. |
| Tenants (FR-010) | Searchable / filterable table (institutions, active students, plan, status, created). **Create tenant** wizard: tenant + system roles + trial subscription + first institution & campus + owner in one transaction, optional one-time temporary password (shown once, never stored or logged). Lifecycle `Activate / Grace / Suspend / Archive` with enforced transitions (ARCHIVED is final), mandatory reason, audit; suspend/archive signs everyone out and closes support windows. |
| Plans & subscriptions (FR-011 – FR-016) | Plans in BDT or USD (minor units), monthly/yearly, seat & campus limits, module entitlements; edits can be re-applied to live subscriptions. Change a tenant's plan (entitlements re-materialised), status, renewal, trial and grace dates — reason required, audited. **SaaS invoices** with their own `SINV-YYYY-NNNNNN` sequence and DRAFT → OPEN → PAID / VOID / UNCOLLECTIBLE lifecycle (race-safe), entirely separate from student fee ledgers (BR-008). |
| Support access (FR-088) | Time-bound (15 min – 8 h), reason-logged windows into one tenant: operators request, a *different* super admin approves/denies; a super admin's own request is self-approved and recorded as such. Read-only and in-console (members + the tenant's audit trail; no impersonation). Every request, decision and view is audited **under the tenant**. Windows expire on their own; revocable. |
| Audit log | Platform-wide security & administrative events with scope / tenant / actor / action / date filters and pagination. |

New permission `platform.billing.manage` (super admin). Table `support_access_grants` is control-plane only (RLS forced, no tenant policy).

## Phase 8 — bell schedule & rooms, portal invitations, online payment, SMS / push

| Item | What shipped |
| --- | --- |
| Bell schedule & rooms (FR-044/045) | **Timetable → Bell schedule & rooms** (`/timetable/setup`, `timetable.manage`): edit, reorder (period number = row order), add/remove periods and breaks; rooms with number, name, campus, capacity and **type** (`PATCH tenant/timetable/rooms/:id`, deactivate keeps history). The API refuses schedule edits that overlap or would strand routine classes (a used period can't be removed or turned into a break) and refuses inactive / off-campus rooms in the builder. The builder re-reads everything immediately. |
| Portal invitations (FR-003/029/030) | Student profile → **Portal access**: single-use, time-limited (7 days) links for the student and each guardian; optional e-mail; revoke; a new link kills the old. Only the token's SHA-256 is stored. Public **`/accept-invite`**: create a login or sign in with an existing one (normal lockout), then — in one transaction — claim the invite (race-safe single use), link `user_id`, add the STUDENT / GUARDIAN membership in that tenant only, audit, and start a session. Expired / used / revoked / unknown links fail closed. |
| Online payment (FR-069, BR-009, BR-010) | Portal **Fees → Pay now** → idempotent PENDING payment (`POST tenant/portal/payments`, one key per click) → gateway checkout (sandbox simulator; `PaymentGateway` port ready for SSLCommerz / bKash / Nagad) → **`/payment/success`**, which only shows the ledger's status and polls it. Confirmation happens only via the signed webhook + server-side verify of transaction, amount and currency; replays are acknowledged without double-crediting. Sandbox: on outside production, `PAYMENT_SANDBOX_ENABLED=true` for demos. |
| SMS & push (FR-072, FR-074) | `NotificationChannelAdapter` for **SMS** (any Bangladeshi format → `+880` E.164, landlines rejected), **e-mail** and **push**; sandbox drivers (`*_PROVIDER=mock`) ready to swap for Twilio / SSL Wireless / FCM / APNs. **`/tenant/notifications/devices`** registers and revokes the caller's own push tokens (owner-only RLS; tokens never echoed). The BullMQ `notifications` worker delivers absence alerts (in-app, SMS, e-mail, push) and announcements (SMS title-only when the tenant opts in, push), logging every `DeliveryAttempt` as SENT / FAILED / SKIPPED with provider reference and masked destination. Policies: *Settings → Institution → Notification policies*. |

## Phase 7 — portal results, period attendance, absence alerts, server PDFs, async exports

| Item | What shipped |
| --- | --- |
| Portal results (FR-075 – FR-077) | `GET tenant/portal/students/:id/results` returns **only PUBLISHED** results (filtered in the query; DRAFT/REVIEWED/APPROVED never leave the DB), pinned to the student's own record or the guardian's linked children. Subject marks, assessment-component breakdown, grade/GP, GPA, pass/fail, position, grading scale. One-click official transcript PDF per result. |
| Subject/period attendance (FR-047) | Attendance screen toggles **Daily roll call ↔ Subject / period**. `GET tenant/attendance/slots` lists the section's timetable periods for that weekday with who may record each and its session state; an "another period" picker covers substitutions. Same fast roll-call UI, keyboard shortcuts and *Mark all present*. |
| Guardian absence alerts (FR-052, FR-074) | Tenant policy `notifyGuardianOnAbsence` (default **off**; `tenant_settings`, owner-only, audited) on *Settings → Institution*. Submitting a **daily** roll call enqueues one BullMQ job (`absence-<session>`, after commit). The worker re-checks the policy, then alerts only the absent child's **linked** guardians: in-app notification (unique per recipient + event) and SMS / e-mail via provider adapters (`SMS_PROVIDER`/`EMAIL_PROVIDER`, `mock` in dev), each logged in `delivery_attempts` with a **masked** destination. Re-runs never duplicate; failed sends are retried alone (atomic claim). |
| Server-side PDFs (FR-060, FR-066, FR-081) | Headless Chromium (`playwright-core`) renders escaped HTML templates with **embedded Noto Sans / Noto Sans Bengali** (correct Bangla shaping), JS disabled and all network blocked. Transcripts (staff + portal), money receipts with verification QR (staff + portal) and report PDFs (≤ 2,000 rows). Every generated document is audited (`document.generated`). Set `PDF_CHROMIUM_PATH` in containers. |
| Async exports (FR-082/083, NFR-023) | `POST tenant/exports` → `export_jobs` row (RLS: **requester-only**) → BullMQ worker rebuilds the requester's permissions at run time, writes CSV/PDF to **private** object storage, marks READY and audits `report.exported`. `POST tenant/exports/:id/download` returns a 5-minute presigned link (audited). Reports UI downloads small results directly and hands > 500 rows to the queue; "Your exports" panel polls until ready. Files expire after `EXPORT_RETENTION_HOURS`. |

Workers run inside the API process (`JOBS_WORKER_ENABLED=false` on web-only replicas). Tests use their own `QUEUE_PREFIX`, so a running dev API never picks up test jobs.

## Phase 6 — admissions, timetable, notices, portals, acceptance suite

| Area | What enforces it |
| --- | --- |
| Admissions (FR-034–037) | Staff intake plus a public form at `/<locale>/apply/<tenant-slug>`: rate-limited, honeypot, idempotency key, tenant resolved from the slug. Applicants check status with the application number and the guardian's mobile. Workflow `SUBMITTED → SHORTLISTED / WAITLISTED → OFFERED → ACCEPTED → ENROLLED` (or `REJECTED` / `WITHDRAWN`) is checked in the API **and** by a trigger. A status change needs an append-only history row written in the same transaction. Required documents (birth certificate, photo, previous result) must be `VERIFIED`. Conversion creates Student + Enrollment + guardian link (existing guardian reused by phone) under a row lock, so repeated or concurrent clicks return the same student. |
| Timetable (FR-044–046) | Bell schedule per institution, rooms per campus, one entry per section/day/period. Double-booking a **section, teacher or room** is rejected by the API with details, by a live check in the builder, and by unique indexes in the database. Teachers get a "My routine" view. |
| Notices & notifications (FR-070–074) | Notices target Everyone / Staff / Students / Guardians, optionally one class or section. Publishing fans out in-app notifications in the same transaction. Payments and result publication also notify the student's and guardians' portal logins. RLS lets only the recipient read or update a notification, even inside the tenant. |
| Portals (FR-075–078) | `/portal` (mobile-first, bottom tabs): home, routine, attendance calendar, results, fees and receipts, notices. Guardians switch between linked children. Every portal read is pinned to students linked to the caller (`students.user_id` / `guardians.user_id`). Anything else is "not found". Only `PUBLISHED` results appear. |

Seeded portal logins (password as above): student `01711000101`; guardian with two children = the guardian's registered phone (printed by `pnpm db:seed`).

### SRS §14.2 acceptance & security suite

Integration and API/DB-level tests use **Vitest** (Jest-compatible API, already the repo's runner) in
`apps/api/test/acceptance-srs-14-2.int.test.ts`. Each test runs against a throwaway database. The browser
journeys use **Playwright** in `apps/e2e` (`pnpm e2e` against a migrated and seeded stack; already-running
servers are reused).

| # | Scenario | API / DB test | Browser (Playwright) |
| --- | --- | --- | --- |
| AC-01 | Cross-tenant IDOR | AC-01 (ids, lists, writes) | tenant isolation › URL tampering |
| AC-02 | Tenant-switching attacks | AC-02 (forged claim, header, switch) | BFF refuses non-tenant / cross-site |
| AC-03 | Teacher scope: attendance | AC-03 | — |
| AC-04 | Teacher scope: marks | AC-04 | — |
| AC-05 | Guardian linked-student isolation | AC-05 (+ cross-tenant guardian) | guardian portal isolation |
| AC-06 | Enrollment history on promotion | AC-06 | — |
| AC-07 | Published result immutability | AC-07 | portal shows published only |
| AC-08 | Grading scale versioning | AC-08 | — |
| AC-09 | Webhook verification & idempotency | AC-09 (forged, bad signature, 3× replay) | — |
| AC-10 | Reversal immutability | AC-10 | — |
| AC-11 | Private files via signed URLs | AC-11 (permission, tenant, unsigned, tampered) | — |
| AC-12 | Refresh-token rotation & revocation | AC-12 (replay, logout, logout-all) | sign-out revokes relay access |

## Phase 5 — fees, financial ledger, reports

Institution → student fees only. ShikkhaDesk's own SaaS billing (`subscriptions`, `saas_invoices`) is a
separate set of tables that the tenant runtime role can only read; nothing in `finance/` touches it (BR-008).

**Money rules.** Every amount is integer paisa: `BIGINT` in PostgreSQL, `bigint` in TypeScript, a decimal
*string* in JSON (`"125050"` = ৳1,250.50). User input goes through `parseMoneyToMinor` (accepts `1,250.5`,
`৳ 300`, Bangla digits) and output through `@shikkhadesk/locale` `money()`. No float ever holds an amount.

| Area | What enforces it |
| --- | --- |
| Fee types / structures (FR-061) | Per institution; a structure is per academic year + class (+ optional campus). Invoices copy amounts, so editing a structure never changes issued bills. |
| Invoices (FR-062) | `INV-YYYY-NNNNNN` from the tenant counter. Bulk runs have a dry-run preview and a `UNIQUE (tenant, student, billing_key)` index (`<structure>:<period>`), so re-running a month never double-bills. Totals, paid amounts and status are **derived by triggers** from items, concessions and allocations; the app cannot write them. |
| Concessions (FR-063) | Discount / scholarship / waiver with a ≥10-char reason. Approved only by someone else holding `concession.approve` (service check **and** `concession_sod` trigger). Approval raises the line discount through a trigger. |
| Payments (FR-064/065) | Required `idempotencyKey` (UUID) + SHA-256 request hash (BR-010): same key + same body replays the original; same key + different body → 409; concurrent duplicates resolve to one row. Oldest-due-first allocation (`allocateFifo`) or explicit lines; no silent overpayment at the counter. |
| Receipts (FR-066) | One per confirmed payment, `RCT-YYYY-NNNNNN`, 12-char verification code, HMAC signature over the printed facts. Public `/verify/<code>` shows masked details and reports `VALID`, `REVERSED` or `TAMPERED`. Printable in light mode, even from dark mode. |
| Immutability (BR-011) | No `DELETE` grant on financial tables, plus no-delete/no-truncate triggers (even for the owner). Allocations, receipts and reversals are append-only. A payment stops counting only through a `payment_reversals` row plus negative allocations; a **deferred commit-time check** proves every payment nets correctly. |
| Online gateway (BR-009) | Adapter port `PaymentGateway`; `SandboxGateway` implements a hosted checkout, HMAC-signed webhooks and server-side `verifyTransaction`. The browser redirect never confirms anything. Webhooks are idempotent, and `UNIQUE (tenant, provider, provider_txn_id)` credits a transaction once. |
| Reports (FR-080–083) | Student ledger (running balance), outstanding dues register, daily collection (net of reversals), exam tabulation. CSV export with BOM and formula-injection guard; print-to-PDF. Every export writes `report.exported` to the audit log with its filters and row count. |
| Dashboards (FR-079) | KPI blocks appear per permission and are computed inside the caller's scope. A teacher sees attendance for their own sections only. |

Seeded data: fee types, per-class structures, Sep–Nov 2026 tuition and a half-yearly exam fee for every
active student, ~200 payments with signed receipts, one bounced cheque reversed, and approved or pending
concessions. Try `accounts@dhaka-ideal.test` (collect, reverse, export) and `admin@dhaka-ideal.test`
(approve concessions).

Env: `RECEIPT_SIGNING_SECRET`, `GATEWAY_SANDBOX_SECRET` (≥32 chars), `PUBLIC_APP_URL`, `PUBLIC_API_URL`.
The sandbox checkout is disabled when `NODE_ENV=production`.

## Phase 4 — attendance, examinations, results

| Rule | Where it is enforced |
| --- | --- |
| One attendance record per (session, student); one session per section/date/subject/period | unique constraints |
| Teachers record only for their assigned sections/subjects (supervisors with `attendance.correct` anywhere in scope) | `AttendanceService` + `teacher_assignments` |
| Submitted attendance changes **only** by inserting a correction (reason required); the correction applies itself | triggers on `attendance_records` / `attendance_corrections` (same-transaction check via `xmin`) |
| Marks: `0 ≤ mark ≤ max`, absent ⇒ no value, writable only while the class result is DRAFT | `marks_guard` trigger + CHECKs |
| Results use the grading version **pinned when the exam was created**; later grading changes never touch them | `exams.grading_version_id` immutable, `results_version_check` trigger |
| Workflow DRAFT → REVIEWED → APPROVED → PUBLISHED (reopen with reason; PUBLISHED terminal) | `exam_classes_guard` trigger + `RESULT_TRANSITIONS` (shared) |
| Published marks/results change only through an append-only `ResultRevision` (before/after snapshot + reason + audit) | triggers on `marks` / `results` / `result_revisions` |
| BD GPA rules (component pass marks, 4th-subject bonus, any compulsory F ⇒ GPA 0.00, truncation) | `computeStudentResult` in `@shikkhadesk/shared` (unit-tested) |

Mark sheets (`/students/:id/transcript`) print on A4 in light colours even from dark mode
(`@media print` block generated by `@shikkhadesk/ui-tokens`).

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

- Password-reset screens (API is ready).
- Malware scanning adapter for uploads (files are marked `NOT_SCANNED` until one exists).
- Section transfers within a year and roll re-numbering tools.
- Redis-backed rate limiting + principal cache before running more than one API instance (limits are per visitor via `BFF_SHARED_SECRET`, but in-memory per instance).
- Real provider adapters behind `NotificationChannelAdapter` (Twilio / SSL Wireless SMS, SES e-mail, FCM / APNs push) and behind `PaymentGateway` (SSLCommerz / bKash / Nagad); the sandbox drivers define the contract.
- Browser push subscription UI (service worker + VAPID) — the device-registration API is ready.
- Replace the placeholder logo SVG (`apps/web/src/components/brand/logo.tsx`) with the official vector.
- Server-side tenant resolution from subdomain → inline `tenantThemeCss()` in `<head>`.
- Prisma 7.10's pg adapter logs a harmless `pg` deprecation warning for nested reads inside transactions (upstream).
- PWA manifest + service worker for the teacher workspace.
- The sandbox gateway keeps its checkouts in memory (single API instance).
- Absence alerts for attendance *corrections* to ABSENT after submission, and a delivery-log viewer for admins.
- Scheduled cleanup job that deletes expired export files from object storage (they are already unreachable after expiry).
- Partial reversals (current reversals are always for the full payment).
