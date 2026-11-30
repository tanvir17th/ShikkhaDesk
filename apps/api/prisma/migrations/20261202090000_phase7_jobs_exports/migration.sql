-- Phase 7: tenant policies (FR-052), delivery log, async exports (FR-081 – FR-083)
-- CreateEnum
CREATE TYPE "DeliveryChannel" AS ENUM ('IN_APP', 'SMS', 'EMAIL');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "ExportFormat" AS ENUM ('CSV', 'PDF');

-- CreateEnum
CREATE TYPE "ExportStatus" AS ENUM ('QUEUED', 'RUNNING', 'READY', 'FAILED');

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "dedupe_key" VARCHAR(160);

-- CreateTable
CREATE TABLE "tenant_settings" (
    "tenant_id" UUID NOT NULL,
    "notify_guardian_on_absence" BOOLEAN NOT NULL DEFAULT false,
    "updated_by_id" UUID,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "tenant_settings_pkey" PRIMARY KEY ("tenant_id")
);

-- CreateTable
CREATE TABLE "delivery_attempts" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "dedupe_key" VARCHAR(160) NOT NULL,
    "channel" "DeliveryChannel" NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "provider" VARCHAR(40) NOT NULL,
    "recipient_user_id" UUID,
    "recipient_masked" VARCHAR(80),
    "status" "DeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "provider_message_id" VARCHAR(120),
    "last_error" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "delivery_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "export_jobs" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "requested_by_id" UUID NOT NULL,
    "report" VARCHAR(40) NOT NULL,
    "format" "ExportFormat" NOT NULL,
    "locale" VARCHAR(8) NOT NULL DEFAULT 'en',
    "filters" JSONB NOT NULL,
    "status" "ExportStatus" NOT NULL DEFAULT 'QUEUED',
    "row_count" INTEGER,
    "storage_key" VARCHAR(300),
    "file_name" VARCHAR(200),
    "size_bytes" INTEGER,
    "error" VARCHAR(500),
    "downloads" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3),

    CONSTRAINT "export_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "delivery_attempts_tenant_id_created_at_idx" ON "delivery_attempts"("tenant_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_attempts_tenant_id_id_key" ON "delivery_attempts"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_attempts_tenant_id_dedupe_key_channel_key" ON "delivery_attempts"("tenant_id", "dedupe_key", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "export_jobs_storage_key_key" ON "export_jobs"("storage_key");

-- CreateIndex
CREATE INDEX "export_jobs_tenant_id_requested_by_id_created_at_idx" ON "export_jobs"("tenant_id", "requested_by_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "export_jobs_tenant_id_id_key" ON "export_jobs"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_tenant_id_user_id_dedupe_key_key" ON "notifications"("tenant_id", "user_id", "dedupe_key");

-- AddForeignKey
ALTER TABLE "tenant_settings" ADD CONSTRAINT "tenant_settings_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_attempts" ADD CONSTRAINT "delivery_attempts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "export_jobs" ADD CONSTRAINT "export_jobs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ════════════════════════════════════════════════════════════════════════════════
-- Hardening (Phase 7)
--   • tenant_settings / delivery_attempts: tenant-isolated, no DELETE
--   • export_jobs: visible ONLY to the person who requested the export (sensitive data)
--   • notifications: dedupe_key is part of the immutable identity
-- ════════════════════════════════════════════════════════════════════════════════

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['tenant_settings', 'delivery_attempts', 'export_jobs'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION app_forbid_tenant_change()', t || '_tenant_immutable', t);
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;

CREATE POLICY tenant_isolation ON tenant_settings FOR ALL
  USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY tenant_isolation ON delivery_attempts FOR ALL
  USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY requester_only ON export_jobs FOR ALL
  USING (tenant_id = app_current_tenant_id() AND requested_by_id = app_current_user_id())
  WITH CHECK (tenant_id = app_current_tenant_id() AND requested_by_id = app_current_user_id());

ALTER TABLE delivery_attempts ADD CONSTRAINT delivery_attempts_attempts CHECK (attempts >= 0);
ALTER TABLE export_jobs
  ADD CONSTRAINT export_jobs_ready_fields CHECK (status <> 'READY' OR (storage_key IS NOT NULL AND file_name IS NOT NULL AND completed_at IS NOT NULL AND expires_at IS NOT NULL)),
  ADD CONSTRAINT export_jobs_downloads CHECK (downloads >= 0);

-- What was asked for can never change after the request; status only moves forward.
CREATE FUNCTION app_export_job_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.requested_by_id, NEW.report, NEW.format, NEW.locale, NEW.filters, NEW.created_at)
     IS DISTINCT FROM (OLD.requested_by_id, OLD.report, OLD.format, OLD.locale, OLD.filters, OLD.created_at) THEN
    RAISE EXCEPTION 'an export request is immutable' USING ERRCODE = '42501';
  END IF;
  IF OLD.status IN ('READY', 'FAILED') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'export job % is final', OLD.status USING ERRCODE = '42501';
  END IF;
  IF OLD.storage_key IS NOT NULL AND NEW.storage_key IS DISTINCT FROM OLD.storage_key THEN
    RAISE EXCEPTION 'an export file cannot be swapped' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER export_jobs_guard BEFORE UPDATE ON export_jobs FOR EACH ROW EXECUTE FUNCTION app_export_job_guard();

CREATE OR REPLACE FUNCTION app_notification_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.user_id, NEW.kind, NEW.title, NEW.body, NEW.link, NEW.announcement_id, NEW.dedupe_key, NEW.created_at)
     IS DISTINCT FROM (OLD.user_id, OLD.kind, OLD.title, OLD.body, OLD.link, OLD.announcement_id, OLD.dedupe_key, OLD.created_at) THEN
    RAISE EXCEPTION 'only the read state of a notification can change' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shikkhadesk_app') THEN
    GRANT SELECT, INSERT, UPDATE ON tenant_settings, delivery_attempts, export_jobs TO shikkhadesk_app;  -- no DELETE: history
  END IF;
END $$;
