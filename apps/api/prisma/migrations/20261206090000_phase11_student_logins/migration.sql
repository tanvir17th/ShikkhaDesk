-- Phase 11: students sign in with their Student ID — no e-mail or mobile (FR-001/002/025).
-- username is an opaque, immutable handle ("student:<student uuid>"). The Student ID itself is
-- resolved from students at sign-in, so correcting an ID never strands or collides a login.
ALTER TABLE users ADD COLUMN username VARCHAR(64);
CREATE UNIQUE INDEX users_username_key ON users (username);
ALTER TABLE users DROP CONSTRAINT users_has_identifier;
ALTER TABLE users ADD CONSTRAINT users_has_identifier CHECK (email IS NOT NULL OR phone IS NOT NULL OR username IS NOT NULL);
ALTER TABLE users ADD CONSTRAINT users_username_format CHECK (username IS NULL OR username ~ '^student:[0-9a-f-]{36}$');
-- Cross-tenant lookup by Student ID when no school code is given.
CREATE INDEX students_student_no_idx ON students (student_no);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shikkhadesk_control') THEN
    GRANT SELECT (full_name_bn, status) ON students TO shikkhadesk_control;
  END IF;
END $$;

-- Owner / institution / campus admins may reset a student's password (FR-002). Existing tenants
-- get it here; new ones from the role templates. Admission officers (student.manage) do not.
INSERT INTO permissions (key, description, module) VALUES ('student.password_reset', 'Reset a student''s portal password (FR-002)', 'student') ON CONFLICT (key) DO NOTHING;
INSERT INTO role_permissions (tenant_id, role_id, permission_key)
  SELECT tenant_id, id, 'student.password_reset' FROM roles WHERE key IN ('TENANT_OWNER', 'INSTITUTION_ADMIN', 'CAMPUS_ADMIN')
  ON CONFLICT DO NOTHING;
