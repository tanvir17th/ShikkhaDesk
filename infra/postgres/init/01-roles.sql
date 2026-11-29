-- Runs once when the volume is first created.
--
-- Two roles, least privilege (NFR-009):
--   shikkhadesk_owner : owns the schema, runs migrations. Superuser in local dev only.
--   shikkhadesk_app   : what the API connects as at runtime. NOT a superuser, does NOT
--                       own the tables and has NO BYPASSRLS, so row-level security
--                       policies always apply to it.
CREATE ROLE shikkhadesk_app LOGIN PASSWORD 'shikkhadesk_app_dev' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
GRANT CONNECT ON DATABASE shikkhadesk TO shikkhadesk_app;

-- Separate database for integration tests (same role model).
CREATE DATABASE shikkhadesk_test OWNER shikkhadesk_owner;
GRANT CONNECT ON DATABASE shikkhadesk_test TO shikkhadesk_app;

-- Control-plane role: used ONLY by the Identity (login, refresh tokens) and Platform
-- (SaaS console) modules, which legitimately span tenants. BYPASSRLS, but no DDL.
CREATE ROLE shikkhadesk_control LOGIN PASSWORD 'shikkhadesk_control_dev' NOSUPERUSER BYPASSRLS NOCREATEDB NOCREATEROLE;
GRANT CONNECT ON DATABASE shikkhadesk TO shikkhadesk_control;
GRANT CONNECT ON DATABASE shikkhadesk_test TO shikkhadesk_control;
