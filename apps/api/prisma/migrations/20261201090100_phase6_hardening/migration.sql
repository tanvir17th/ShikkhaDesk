-- ════════════════════════════════════════════════════════════════════════════════
-- ShikkhaDesk 0014 — admissions, timetable, announcements, notifications
--   • Admission workflow + one-time conversion enforced in the database (FR-036/037)
--   • Timetable double-booking impossible: section / teacher / room per slot (FR-045)
--   • Notifications readable ONLY by their recipient — even inside the tenant (FR-074)
-- ════════════════════════════════════════════════════════════════════════════════

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'admission_applications', 'admission_documents', 'admission_status_history', 'rooms', 'periods',
    'timetable_entries', 'announcements', 'notifications'
  ] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION app_forbid_tenant_change()', t || '_tenant_immutable', t);
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    IF t <> 'notifications' THEN
      EXECUTE format('CREATE POLICY tenant_isolation ON %I FOR ALL USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id())', t);
    END IF;
  END LOOP;
END $$;

-- Notifications: anyone in the tenant may CREATE one (announcement fan-out), but only the
-- recipient can see or update it. Still tenant-pinned.
CREATE POLICY tenant_isolation ON notifications FOR INSERT WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY recipient_read ON notifications FOR SELECT USING (tenant_id = app_current_tenant_id() AND user_id = app_current_user_id());
CREATE POLICY recipient_update ON notifications FOR UPDATE USING (tenant_id = app_current_tenant_id() AND user_id = app_current_user_id())
  WITH CHECK (tenant_id = app_current_tenant_id() AND user_id = app_current_user_id());

CREATE FUNCTION app_notification_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.user_id, NEW.kind, NEW.title, NEW.body, NEW.link, NEW.announcement_id, NEW.created_at)
     IS DISTINCT FROM (OLD.user_id, OLD.kind, OLD.title, OLD.body, OLD.link, OLD.announcement_id, OLD.created_at) THEN
    RAISE EXCEPTION 'only the read state of a notification can change' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER notifications_guard BEFORE UPDATE ON notifications FOR EACH ROW EXECUTE FUNCTION app_notification_guard();

CREATE TRIGGER admission_status_history_append_only BEFORE UPDATE OR DELETE ON admission_status_history FOR EACH ROW EXECUTE FUNCTION app_append_only();

-- ── Portal identities: one student / guardian record per login per tenant ───────
CREATE UNIQUE INDEX students_user_unique ON students (tenant_id, user_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX guardians_user_unique ON guardians (tenant_id, user_id) WHERE user_id IS NOT NULL;

-- ── Admissions ─────────────────────────────────────────────────────────────────
ALTER TABLE admission_applications
  ADD CONSTRAINT admission_guardian_phone CHECK (guardian_phone ~ '^01[3-9][0-9]{8}$'),
  ADD CONSTRAINT admission_enrolled_fields CHECK ((status = 'ENROLLED') = (student_id IS NOT NULL AND enrollment_id IS NOT NULL AND converted_at IS NOT NULL));

CREATE FUNCTION app_admission_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE yr uuid; cls uuid; cmp uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'SUBMITTED' THEN RAISE EXCEPTION 'applications start as submitted' USING ERRCODE = '42501'; END IF;
  ELSE
    IF OLD.status = 'ENROLLED' THEN
      RAISE EXCEPTION 'an enrolled application is closed' USING ERRCODE = '42501', CONSTRAINT = 'admission_closed';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
         (OLD.status = 'SUBMITTED'   AND NEW.status IN ('SHORTLISTED', 'WAITLISTED', 'REJECTED', 'WITHDRAWN')) OR
         (OLD.status = 'SHORTLISTED' AND NEW.status IN ('OFFERED', 'WAITLISTED', 'REJECTED', 'WITHDRAWN')) OR
         (OLD.status = 'WAITLISTED'  AND NEW.status IN ('SHORTLISTED', 'OFFERED', 'REJECTED', 'WITHDRAWN')) OR
         (OLD.status = 'OFFERED'     AND NEW.status IN ('ACCEPTED', 'REJECTED', 'WITHDRAWN')) OR
         (OLD.status = 'ACCEPTED'    AND NEW.status IN ('ENROLLED', 'WITHDRAWN'))) THEN
      RAISE EXCEPTION 'admission cannot move from % to %', OLD.status, NEW.status USING ERRCODE = '42501', CONSTRAINT = 'admission_transition';
    END IF;
    -- Every status change leaves a history row written in the same transaction.
    IF NEW.status IS DISTINCT FROM OLD.status AND NOT EXISTS (
         SELECT 1 FROM admission_status_history h
          WHERE h.application_id = NEW.id AND h.to_status = NEW.status AND app_row_in_current_tx(h.xmin)) THEN
      RAISE EXCEPTION 'admission status changes need a history entry' USING ERRCODE = '42501', CONSTRAINT = 'admission_transition';
    END IF;
    IF NEW.status = 'ENROLLED' AND EXISTS (
         SELECT 1 FROM admission_documents d WHERE d.application_id = NEW.id AND d.required AND d.status <> 'VERIFIED') THEN
      RAISE EXCEPTION 'required documents are not verified' USING ERRCODE = '23514', CONSTRAINT = 'admission_documents_incomplete';
    END IF;
    IF (NEW.institution_id, NEW.number, NEW.source, NEW.idempotency_key, NEW.submitted_at)
       IS DISTINCT FROM (OLD.institution_id, OLD.number, OLD.source, OLD.idempotency_key, OLD.submitted_at) THEN
      RAISE EXCEPTION 'application identity is immutable' USING ERRCODE = '42501';
    END IF;
  END IF;
  SELECT institution_id INTO yr FROM academic_years WHERE id = NEW.academic_year_id;
  SELECT institution_id INTO cls FROM classes WHERE id = NEW.class_id;
  IF yr IS DISTINCT FROM NEW.institution_id OR cls IS DISTINCT FROM NEW.institution_id THEN
    RAISE EXCEPTION 'year and class must belong to the institution' USING ERRCODE = '23514', CONSTRAINT = 'admission_scope';
  END IF;
  IF NEW.campus_id IS NOT NULL THEN
    SELECT institution_id INTO cmp FROM campuses WHERE id = NEW.campus_id;
    IF cmp IS DISTINCT FROM NEW.institution_id THEN
      RAISE EXCEPTION 'campus must belong to the institution' USING ERRCODE = '23514', CONSTRAINT = 'admission_scope';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER admission_applications_guard BEFORE INSERT OR UPDATE ON admission_applications FOR EACH ROW EXECUTE FUNCTION app_admission_guard();

CREATE FUNCTION app_admission_document_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT status FROM admission_applications WHERE id = NEW.application_id) IN ('ENROLLED', 'REJECTED', 'WITHDRAWN') THEN
    RAISE EXCEPTION 'the application is closed' USING ERRCODE = '42501', CONSTRAINT = 'admission_closed';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.application_id, NEW.kind, NEW.required) IS DISTINCT FROM (OLD.application_id, OLD.kind, OLD.required) THEN
    RAISE EXCEPTION 'checklist items are fixed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER admission_documents_guard BEFORE INSERT OR UPDATE ON admission_documents FOR EACH ROW EXECUTE FUNCTION app_admission_document_guard();

-- ── Timetable ──────────────────────────────────────────────────────────────────
ALTER TABLE timetable_entries
  ADD CONSTRAINT timetable_day CHECK (day_of_week BETWEEN 0 AND 6),
  ADD CONSTRAINT timetable_period CHECK (period BETWEEN 1 AND 12);
ALTER TABLE periods
  ADD CONSTRAINT periods_number CHECK (number BETWEEN 1 AND 12),
  ADD CONSTRAINT periods_times CHECK (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND end_time > start_time);

-- The section is already unique per slot (Prisma). Teachers and rooms too:
CREATE UNIQUE INDEX timetable_teacher_slot ON timetable_entries (tenant_id, academic_year_id, day_of_week, period, teacher_id) WHERE teacher_id IS NOT NULL;
CREATE UNIQUE INDEX timetable_room_slot ON timetable_entries (tenant_id, academic_year_id, day_of_week, period, room_id) WHERE room_id IS NOT NULL;

CREATE FUNCTION app_timetable_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sec record; yr uuid; room_campus uuid;
BEGIN
  SELECT s.campus_id, c.institution_id INTO sec FROM sections s JOIN classes c ON c.id = s.class_id WHERE s.id = NEW.section_id;
  SELECT institution_id INTO yr FROM academic_years WHERE id = NEW.academic_year_id;
  IF yr IS DISTINCT FROM sec.institution_id THEN
    RAISE EXCEPTION 'academic year and section belong to different institutions' USING ERRCODE = '23514', CONSTRAINT = 'timetable_scope';
  END IF;
  IF NEW.room_id IS NOT NULL THEN
    SELECT campus_id INTO room_campus FROM rooms WHERE id = NEW.room_id;
    IF room_campus IS DISTINCT FROM sec.campus_id THEN
      RAISE EXCEPTION 'room is on another campus' USING ERRCODE = '23514', CONSTRAINT = 'timetable_scope';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER timetable_entries_guard BEFORE INSERT OR UPDATE ON timetable_entries FOR EACH ROW EXECUTE FUNCTION app_timetable_guard();

-- ── Announcements ──────────────────────────────────────────────────────────────
ALTER TABLE announcements ADD CONSTRAINT announcements_target CHECK (section_id IS NULL OR class_id IS NOT NULL);

-- ── Grants ─────────────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shikkhadesk_app') THEN
    GRANT SELECT, INSERT, UPDATE ON admission_applications, admission_documents TO shikkhadesk_app;    -- no DELETE: history
    GRANT SELECT, INSERT ON admission_status_history TO shikkhadesk_app;                                -- append-only
    GRANT SELECT, INSERT, UPDATE, DELETE ON rooms, periods, timetable_entries, announcements TO shikkhadesk_app;
    GRANT SELECT, INSERT, UPDATE ON notifications TO shikkhadesk_app;
  END IF;
END $$;
