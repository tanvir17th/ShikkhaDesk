-- Phase 9: SaaS platform console — support access (FR-088), SaaS invoice numbering, KPIs
-- CreateEnum
CREATE TYPE "SupportGrantStatus" AS ENUM ('PENDING', 'ACTIVE', 'DENIED', 'REVOKED');

-- CreateTable
CREATE TABLE "support_access_grants" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "requested_by_id" UUID NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "duration_minutes" INTEGER NOT NULL,
    "status" "SupportGrantStatus" NOT NULL DEFAULT 'PENDING',
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "decision_note" VARCHAR(500),
    "expires_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_access_grants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "support_access_grants_tenant_id_created_at_idx" ON "support_access_grants"("tenant_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "support_access_grants_requested_by_id_status_idx" ON "support_access_grants"("requested_by_id", "status");

-- AddForeignKey
ALTER TABLE "support_access_grants" ADD CONSTRAINT "support_access_grants_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ════════════════════════════════════════════════════════════════════════════════
-- Hardening (Phase 9 — platform console)
--   • support_access_grants: control plane only (RLS forced, no policy → the tenant data-plane
--     role sees nothing); decisions are final; durations bounded
--   • SaaS invoice numbers from a sequence (gap-free enough for SaaS billing, race-free)
--   • control role may COUNT active students for platform KPIs (status column only)
-- ════════════════════════════════════════════════════════════════════════════════
ALTER TABLE support_access_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_access_grants FORCE ROW LEVEL SECURITY;
CREATE TRIGGER support_access_grants_tenant_immutable BEFORE UPDATE ON support_access_grants FOR EACH ROW EXECUTE FUNCTION app_forbid_tenant_change();

ALTER TABLE support_access_grants
  ADD CONSTRAINT support_grants_duration CHECK (duration_minutes BETWEEN 15 AND 480),
  ADD CONSTRAINT support_grants_active_window CHECK (status <> 'ACTIVE' OR (decided_at IS NOT NULL AND expires_at IS NOT NULL AND expires_at <= decided_at + make_interval(mins => duration_minutes)));

CREATE FUNCTION app_support_grant_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.tenant_id, NEW.requested_by_id, NEW.reason, NEW.duration_minutes, NEW.created_at)
     IS DISTINCT FROM (OLD.tenant_id, OLD.requested_by_id, OLD.reason, OLD.duration_minutes, OLD.created_at) THEN
    RAISE EXCEPTION 'a support access request is immutable' USING ERRCODE = '42501';
  END IF;
  IF NOT ((OLD.status = 'PENDING' AND NEW.status IN ('ACTIVE', 'DENIED', 'REVOKED')) OR (OLD.status = 'ACTIVE' AND NEW.status = 'REVOKED') OR OLD.status = NEW.status) THEN
    RAISE EXCEPTION 'support access cannot move from % to %', OLD.status, NEW.status USING ERRCODE = '42501';
  END IF;
  IF OLD.status IN ('DENIED', 'REVOKED') AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'this support access decision is final' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER support_access_grants_guard BEFORE UPDATE ON support_access_grants FOR EACH ROW EXECUTE FUNCTION app_support_grant_guard();

CREATE SEQUENCE saas_invoice_number_seq;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shikkhadesk_control') THEN
    GRANT SELECT, INSERT, UPDATE ON support_access_grants TO shikkhadesk_control;
    GRANT USAGE ON SEQUENCE saas_invoice_number_seq TO shikkhadesk_control;
    GRANT SELECT (status) ON students TO shikkhadesk_control;
  END IF;
END $$;
