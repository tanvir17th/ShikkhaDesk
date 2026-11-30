-- Phase 10: staff logins (FR-003/039), forced password change, assignment-bound teachers (FR-033/040)
ALTER TABLE users ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE portal_invitations ADD COLUMN employee_id UUID, ADD COLUMN role_key VARCHAR(40);
ALTER TABLE portal_invitations ADD CONSTRAINT "portal_invitations_tenant_id_employee_id_fkey"
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE portal_invitations DROP CONSTRAINT portal_invitations_target;
ALTER TABLE portal_invitations ADD CONSTRAINT portal_invitations_target CHECK (
  (kind = 'STUDENT'  AND student_id  IS NOT NULL AND guardian_id IS NULL AND employee_id IS NULL AND role_key IS NULL) OR
  (kind = 'GUARDIAN' AND guardian_id IS NOT NULL AND student_id  IS NULL AND employee_id IS NULL AND role_key IS NULL) OR
  (kind = 'EMPLOYEE' AND employee_id IS NOT NULL AND role_key IS NOT NULL AND student_id IS NULL AND guardian_id IS NULL));

-- One staff record per login per tenant (students and guardians already have this).
CREATE UNIQUE INDEX employees_user_unique ON employees (tenant_id, user_id) WHERE user_id IS NOT NULL;

CREATE OR REPLACE FUNCTION app_invitation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.kind, NEW.student_id, NEW.guardian_id, NEW.employee_id, NEW.role_key, NEW.token_hash, NEW.expires_at, NEW.created_by_id, NEW.created_at)
     IS DISTINCT FROM (OLD.kind, OLD.student_id, OLD.guardian_id, OLD.employee_id, OLD.role_key, OLD.token_hash, OLD.expires_at, OLD.created_by_id, OLD.created_at) THEN
    RAISE EXCEPTION 'an invitation is immutable' USING ERRCODE = '42501';
  END IF;
  IF OLD.used_at IS NOT NULL OR OLD.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'this invitation was already used or revoked' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shikkhadesk_control') THEN
    GRANT SELECT (id, tenant_id, employee_no, user_id, status, full_name, campus_id, phone, email) ON employees TO shikkhadesk_control;
    GRANT UPDATE (user_id, updated_at) ON employees TO shikkhadesk_control;
    GRANT SELECT (id, tenant_id, employee_id, is_active) ON teachers TO shikkhadesk_control;
    GRANT SELECT (id, tenant_id, teacher_id, section_id, subject_id, role, effective_from, effective_to) ON teacher_assignments TO shikkhadesk_control;
  END IF;
END $$;
