-- Phase 8: rooms UI, portal invitations (FR-003/029/030), push devices + SMS announcements (FR-072)
-- CreateEnum
CREATE TYPE "RoomType" AS ENUM ('CLASSROOM', 'LAB', 'LIBRARY', 'HALL', 'OFFICE', 'OTHER');

-- CreateEnum
CREATE TYPE "InvitationKind" AS ENUM ('STUDENT', 'GUARDIAN');

-- CreateEnum
CREATE TYPE "PushPlatform" AS ENUM ('WEB', 'ANDROID', 'IOS');

-- AlterEnum
ALTER TYPE "DeliveryChannel" ADD VALUE 'PUSH';

-- AlterTable
ALTER TABLE "rooms" ADD COLUMN     "type" "RoomType" NOT NULL DEFAULT 'CLASSROOM';

-- AlterTable
ALTER TABLE "tenant_settings" ADD COLUMN     "push_notifications" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "sms_announcements" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "portal_invitations" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "kind" "InvitationKind" NOT NULL,
    "student_id" UUID,
    "guardian_id" UUID,
    "token_hash" CHAR(64) NOT NULL,
    "sent_to" VARCHAR(80),
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "used_by_id" UUID,
    "revoked_at" TIMESTAMPTZ(3),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "portal_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "push_devices" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "platform" "PushPlatform" NOT NULL,
    "token" VARCHAR(512) NOT NULL,
    "label" VARCHAR(80),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(3),

    CONSTRAINT "push_devices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "portal_invitations_token_hash_key" ON "portal_invitations"("token_hash");

-- CreateIndex
CREATE INDEX "portal_invitations_tenant_id_student_id_idx" ON "portal_invitations"("tenant_id", "student_id");

-- CreateIndex
CREATE INDEX "portal_invitations_tenant_id_guardian_id_idx" ON "portal_invitations"("tenant_id", "guardian_id");

-- CreateIndex
CREATE UNIQUE INDEX "portal_invitations_tenant_id_id_key" ON "portal_invitations"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "push_devices_tenant_id_user_id_idx" ON "push_devices"("tenant_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "push_devices_tenant_id_id_key" ON "push_devices"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "push_devices_tenant_id_user_id_token_key" ON "push_devices"("tenant_id", "user_id", "token");

-- AddForeignKey
ALTER TABLE "portal_invitations" ADD CONSTRAINT "portal_invitations_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_invitations" ADD CONSTRAINT "portal_invitations_tenant_id_student_id_fkey" FOREIGN KEY ("tenant_id", "student_id") REFERENCES "students"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_invitations" ADD CONSTRAINT "portal_invitations_tenant_id_guardian_id_fkey" FOREIGN KEY ("tenant_id", "guardian_id") REFERENCES "guardians"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "push_devices" ADD CONSTRAINT "push_devices_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "push_devices" ADD CONSTRAINT "push_devices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ════════════════════════════════════════════════════════════════════════════════
-- Hardening (Phase 8)
--   • portal_invitations: tenant-isolated; identity immutable; used / revoked is final
--   • push_devices: only the owner sees their devices (the system worker may read to deliver)
--   • control role (accepting an invite crosses tenant + identity): column-level grants only
-- ════════════════════════════════════════════════════════════════════════════════

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['portal_invitations', 'push_devices'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION app_forbid_tenant_change()', t || '_tenant_immutable', t);
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;

CREATE POLICY tenant_isolation ON portal_invitations FOR ALL
  USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY owner_or_system ON push_devices FOR ALL
  USING (tenant_id = app_current_tenant_id() AND (user_id = app_current_user_id() OR app_current_user_id() IS NULL))
  WITH CHECK (tenant_id = app_current_tenant_id() AND (user_id = app_current_user_id() OR app_current_user_id() IS NULL));

ALTER TABLE portal_invitations
  ADD CONSTRAINT portal_invitations_target CHECK (
    (kind = 'STUDENT' AND student_id IS NOT NULL AND guardian_id IS NULL) OR
    (kind = 'GUARDIAN' AND guardian_id IS NOT NULL AND student_id IS NULL)),
  ADD CONSTRAINT portal_invitations_used CHECK ((used_at IS NULL) = (used_by_id IS NULL)),
  ADD CONSTRAINT portal_invitations_expiry CHECK (expires_at > created_at);
ALTER TABLE rooms ADD CONSTRAINT rooms_capacity CHECK (capacity IS NULL OR capacity BETWEEN 1 AND 2000);

CREATE FUNCTION app_invitation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.kind, NEW.student_id, NEW.guardian_id, NEW.token_hash, NEW.expires_at, NEW.created_by_id, NEW.created_at)
     IS DISTINCT FROM (OLD.kind, OLD.student_id, OLD.guardian_id, OLD.token_hash, OLD.expires_at, OLD.created_by_id, OLD.created_at) THEN
    RAISE EXCEPTION 'an invitation is immutable' USING ERRCODE = '42501';
  END IF;
  IF OLD.used_at IS NOT NULL OR OLD.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'this invitation was already used or revoked' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER portal_invitations_guard BEFORE UPDATE ON portal_invitations FOR EACH ROW EXECUTE FUNCTION app_invitation_guard();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shikkhadesk_app') THEN
    GRANT SELECT, INSERT, UPDATE ON portal_invitations, push_devices TO shikkhadesk_app;   -- no DELETE: history
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shikkhadesk_control') THEN
    GRANT SELECT, UPDATE ON portal_invitations TO shikkhadesk_control;
    GRANT SELECT (id, tenant_id, user_id, full_name, institution_id) ON students TO shikkhadesk_control;
    GRANT UPDATE (user_id) ON students TO shikkhadesk_control;
    GRANT SELECT (id, tenant_id, user_id, full_name, phone, email) ON guardians TO shikkhadesk_control;
    GRANT UPDATE (user_id) ON guardians TO shikkhadesk_control;
    GRANT SELECT (tenant_id, student_id, guardian_id) ON student_guardians TO shikkhadesk_control;
  END IF;
END $$;
