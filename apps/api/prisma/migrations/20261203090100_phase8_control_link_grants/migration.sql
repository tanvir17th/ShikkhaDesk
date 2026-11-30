-- Accepting a portal invitation links a login to a student / guardian record. Prisma also
-- bumps updated_at on that UPDATE, so the control role needs exactly these two columns.
-- (Re-runnable: GRANT is idempotent.)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shikkhadesk_control') THEN
    GRANT UPDATE (user_id, updated_at) ON students, guardians TO shikkhadesk_control;
    -- Prisma always selects the primary key alongside requested columns.
    GRANT SELECT (id) ON student_guardians TO shikkhadesk_control;
  END IF;
END $$;
