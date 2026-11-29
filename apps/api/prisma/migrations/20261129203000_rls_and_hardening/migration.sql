-- ════════════════════════════════════════════════════════════════════════════════
-- ShikkhaDesk 0002 — tenant isolation hardening (SRS 7.2, 7.3, 10.2, FR-084)
--
--   A. Integrity constraints Prisma cannot express
--   B. tenant_id is immutable (composite FKs use ON UPDATE CASCADE; a changed
--      tenant_id would otherwise drag children into another tenant)
--   C. Append-only audit log
--   D. Row-level security, keyed on app.current_tenant_id / app.current_user_id,
--      set with set_config(..., is_local => true) per transaction by the API
--   E. Least-privilege grants for the runtime roles
--
-- Every NEW tenant-owned table must: add tenant_id + UNIQUE (tenant_id, id), get the
-- immutability trigger, ENABLE + FORCE RLS with tenant_isolation, and explicit GRANTs.
-- test/tenant-isolation.int.test.ts fails if a tenant_id table lacks forced RLS.
-- ════════════════════════════════════════════════════════════════════════════════

-- ── A. Integrity ───────────────────────────────────────────────────────────────
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_slug_format"
  CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$');

ALTER TABLE "users" ADD CONSTRAINT "users_has_identifier"
  CHECK (email IS NOT NULL OR phone IS NOT NULL);
ALTER TABLE "users" ADD CONSTRAINT "users_email_lowercase"
  CHECK (email IS NULL OR email = lower(email));

ALTER TABLE "membership_roles" ADD CONSTRAINT "membership_roles_scope_consistent" CHECK (
     (scope_type = 'TENANT'      AND institution_id IS NULL     AND campus_id IS NULL)
  OR (scope_type = 'INSTITUTION' AND institution_id IS NOT NULL AND campus_id IS NULL)
  OR (scope_type = 'CAMPUS'      AND campus_id IS NOT NULL)
);
-- Same role at the same scope can be granted only once (NULLs compare equal, PG15+).
CREATE UNIQUE INDEX "membership_roles_unique_grant" ON "membership_roles"
  (membership_id, role_id, scope_type, institution_id, campus_id) NULLS NOT DISTINCT;

-- At most one live subscription per tenant (FR-012).
CREATE UNIQUE INDEX "subscriptions_one_live_per_tenant" ON "subscriptions" (tenant_id)
  WHERE status IN ('TRIALING', 'ACTIVE', 'PAST_DUE', 'GRACE');

ALTER TABLE "subscription_plans" ADD CONSTRAINT "subscription_plans_price_nonneg" CHECK (price_minor >= 0);
ALTER TABLE "saas_invoices" ADD CONSTRAINT "saas_invoices_amounts_valid"
  CHECK (subtotal_minor >= 0 AND tax_minor >= 0 AND total_minor = subtotal_minor + tax_minor);
ALTER TABLE "saas_invoices" ADD CONSTRAINT "saas_invoices_period_valid" CHECK (period_end > period_start);
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_period_valid" CHECK (current_period_end > current_period_start);

-- ── Helper functions ───────────────────────────────────────────────────────────
-- current_setting(..., true) returns NULL/'' when unset → no tenant → no rows.
CREATE FUNCTION app_current_tenant_id() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE
  AS $$ SELECT nullif(current_setting('app.current_tenant_id', true), '')::uuid $$;

CREATE FUNCTION app_current_user_id() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE
  AS $$ SELECT nullif(current_setting('app.current_user_id', true), '')::uuid $$;

-- ── B. tenant_id immutability ──────────────────────────────────────────────────
CREATE FUNCTION app_forbid_tenant_change() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
    RAISE EXCEPTION 'tenant_id is immutable on %', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

-- ── C. Append-only audit log ───────────────────────────────────────────────────
CREATE FUNCTION app_audit_append_only() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only' USING ERRCODE = '42501';
END $$;

CREATE TRIGGER audit_logs_append_only
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION app_audit_append_only();
CREATE TRIGGER audit_logs_no_truncate
  BEFORE TRUNCATE ON "audit_logs"
  FOR EACH STATEMENT EXECUTE FUNCTION app_audit_append_only();

-- ── D. Row-level security ──────────────────────────────────────────────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'subscriptions', 'subscription_entitlements', 'saas_invoices',
    'institutions', 'campuses',
    'memberships', 'roles', 'role_permissions', 'membership_roles'
  ] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION app_forbid_tenant_change()', t || '_tenant_immutable', t);
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I FOR ALL
         USING (tenant_id = app_current_tenant_id())
         WITH CHECK (tenant_id = app_current_tenant_id())', t);
  END LOOP;
END $$;

-- A signed-in user may see their OWN memberships across tenants (tenant picker, FR-006),
-- read-only. Writes still require the tenant context.
CREATE POLICY membership_self_read ON "memberships" FOR SELECT
  USING (user_id = app_current_user_id());

-- Audit: tenant-scoped read + insert. Platform events (tenant_id NULL) are invisible here.
ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "audit_logs" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_read ON "audit_logs" FOR SELECT
  USING (tenant_id = app_current_tenant_id());
CREATE POLICY tenant_isolation_insert ON "audit_logs" FOR INSERT
  WITH CHECK (tenant_id = app_current_tenant_id());

-- Tenants: visible only as the current tenant or one the user belongs to.
ALTER TABLE "tenants" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_visibility ON "tenants" FOR SELECT
  USING (id = app_current_tenant_id() OR id IN (SELECT tenant_id FROM memberships WHERE user_id = app_current_user_id()));

-- Users (global identity): yourself, or people who are members of the current tenant.
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
CREATE POLICY user_visibility ON "users" FOR SELECT USING (
  id = app_current_user_id()
  OR EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = users.id AND m.tenant_id = app_current_tenant_id())
);

-- ── E. Grants (deny by default; fail closed if roles are missing) ───────────────
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shikkhadesk_app') THEN
    GRANT USAGE ON SCHEMA public TO shikkhadesk_app;
    GRANT EXECUTE ON FUNCTION app_current_tenant_id(), app_current_user_id() TO shikkhadesk_app;
    -- Tenant data plane
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      institutions, campuses, memberships, roles, role_permissions, membership_roles
      TO shikkhadesk_app;
    GRANT SELECT ON subscriptions, subscription_entitlements, saas_invoices TO shikkhadesk_app;
    GRANT SELECT, INSERT ON audit_logs TO shikkhadesk_app;
    -- Reference data
    GRANT SELECT ON tenants, permissions, subscription_plans TO shikkhadesk_app;
    -- Users: no access to password_hash or lockout counters.
    GRANT SELECT (id, email, phone, full_name, status, last_login_at, created_at, updated_at) ON users TO shikkhadesk_app;
    -- Deliberately NOT granted: refresh_tokens, password_reset_tokens,
    -- platform_role_assignments, _prisma_migrations.
  ELSE
    RAISE NOTICE 'role shikkhadesk_app missing — runtime grants skipped (fail closed)';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shikkhadesk_control') THEN
    GRANT USAGE ON SCHEMA public TO shikkhadesk_control;
    GRANT EXECUTE ON FUNCTION app_current_tenant_id(), app_current_user_id() TO shikkhadesk_control;
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      tenants, subscription_plans, subscriptions, subscription_entitlements, saas_invoices,
      users, platform_role_assignments, institutions, campuses, memberships, permissions,
      roles, role_permissions, membership_roles, refresh_tokens, password_reset_tokens
      TO shikkhadesk_control;
    GRANT SELECT, INSERT ON audit_logs TO shikkhadesk_control;
  ELSE
    RAISE NOTICE 'role shikkhadesk_control missing — control grants skipped (fail closed)';
  END IF;
END $$;
