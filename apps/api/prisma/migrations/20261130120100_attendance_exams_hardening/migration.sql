-- ════════════════════════════════════════════════════════════════════════════════
-- ShikkhaDesk 0007 — attendance & examination integrity (FR-047–060, BR-005–007)
--
-- Core idea: a submitted attendance record, a mark or a result of a non-draft class can
-- change ONLY if the same transaction has already written an append-only history row
-- (attendance_corrections / result_revisions). "Same transaction" is checked with the
-- row's xmin, so no client-settable flag can bypass it.
-- ════════════════════════════════════════════════════════════════════════════════

-- Row was written by the current top-level transaction (we never use savepoints here).
CREATE FUNCTION app_row_in_current_tx(row_xmin xid) RETURNS boolean
  LANGUAGE sql VOLATILE
  AS $$ SELECT row_xmin::text::bigint = (txid_current() % 4294967296) $$;

-- ── Isolation for every new table ──────────────────────────────────────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'attendance_sessions', 'attendance_records', 'attendance_corrections', 'exams', 'exam_classes',
    'exam_subjects', 'assessment_components', 'marks', 'results', 'result_revisions'
  ] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION app_forbid_tenant_change()', t || '_tenant_immutable', t);
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I FOR ALL USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id())', t);
  END LOOP;
END $$;

CREATE TRIGGER attendance_corrections_append_only BEFORE UPDATE OR DELETE ON attendance_corrections FOR EACH ROW EXECUTE FUNCTION app_append_only();
CREATE TRIGGER result_revisions_append_only BEFORE UPDATE OR DELETE ON result_revisions FOR EACH ROW EXECUTE FUNCTION app_append_only();

-- ── Attendance sessions ────────────────────────────────────────────────────────
-- One session per section/date/subject/period (NULLs equal: one daily roll-call).
CREATE UNIQUE INDEX attendance_sessions_unique_key ON attendance_sessions
  (tenant_id, section_id, date, subject_id, period) NULLS NOT DISTINCT;
ALTER TABLE attendance_sessions ADD CONSTRAINT attendance_sessions_period CHECK (period IS NULL OR period BETWEEN 1 AND 12);

CREATE FUNCTION app_attendance_session_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sec record; yr record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'SUBMITTED' THEN RAISE EXCEPTION 'submitted attendance cannot be deleted' USING ERRCODE = '42501'; END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'SUBMITTED' AND NEW.status = 'DRAFT' THEN RAISE EXCEPTION 'submitted attendance cannot be reopened' USING ERRCODE = '42501'; END IF;
    IF (NEW.section_id, NEW.date, NEW.subject_id, NEW.period, NEW.academic_year_id) IS DISTINCT FROM (OLD.section_id, OLD.date, OLD.subject_id, OLD.period, OLD.academic_year_id) THEN
      RAISE EXCEPTION 'attendance session key is immutable' USING ERRCODE = '42501';
    END IF;
  END IF;
  SELECT s.campus_id, c.institution_id INTO sec FROM sections s JOIN classes c ON c.id = s.class_id WHERE s.id = NEW.section_id;
  SELECT institution_id, start_date, end_date INTO yr FROM academic_years WHERE id = NEW.academic_year_id;
  IF sec.campus_id IS DISTINCT FROM NEW.campus_id THEN RAISE EXCEPTION 'campus does not match the section' USING ERRCODE = '23514'; END IF;
  IF yr.institution_id IS DISTINCT FROM sec.institution_id OR NEW.date NOT BETWEEN yr.start_date AND yr.end_date THEN
    RAISE EXCEPTION 'attendance date must fall within the academic year' USING ERRCODE = '23514', CONSTRAINT = 'attendance_date_in_year';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER attendance_sessions_guard BEFORE INSERT OR UPDATE OR DELETE ON attendance_sessions
  FOR EACH ROW EXECUTE FUNCTION app_attendance_session_guard();

-- ── Attendance records: frozen once submitted, except through a correction ──────
CREATE FUNCTION app_attendance_record_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st "AttendanceSessionStatus";
BEGIN
  SELECT status INTO st FROM attendance_sessions WHERE id = COALESCE(NEW.session_id, OLD.session_id);
  IF TG_OP = 'DELETE' THEN
    IF st = 'SUBMITTED' THEN RAISE EXCEPTION 'submitted attendance cannot be deleted' USING ERRCODE = '42501'; END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF st = 'SUBMITTED' THEN RAISE EXCEPTION 'submitted attendance is closed' USING ERRCODE = '42501'; END IF;
    RETURN NEW;
  END IF;
  IF (NEW.session_id, NEW.student_id, NEW.enrollment_id) IS DISTINCT FROM (OLD.session_id, OLD.student_id, OLD.enrollment_id) THEN
    RAISE EXCEPTION 'attendance record identity is immutable' USING ERRCODE = '42501';
  END IF;
  IF st = 'SUBMITTED' AND NOT EXISTS (
       SELECT 1 FROM attendance_corrections c
        WHERE c.record_id = NEW.id AND c.to_status = NEW.status AND app_row_in_current_tx(c.xmin)) THEN
    RAISE EXCEPTION 'submitted attendance changes require a correction with a reason' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER attendance_records_guard BEFORE INSERT OR UPDATE OR DELETE ON attendance_records
  FOR EACH ROW EXECUTE FUNCTION app_attendance_record_guard();

-- Inserting a correction applies it (the record update then passes the guard above).
CREATE FUNCTION app_apply_attendance_correction() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cur "AttendanceStatus";
BEGIN
  SELECT status INTO cur FROM attendance_records WHERE id = NEW.record_id;
  IF cur IS DISTINCT FROM NEW.from_status THEN
    RAISE EXCEPTION 'correction is stale: the record is now %', cur USING ERRCODE = '40001';
  END IF;
  UPDATE attendance_records SET status = NEW.to_status, updated_at = now() WHERE id = NEW.record_id;
  RETURN NULL;
END $$;
CREATE TRIGGER attendance_corrections_apply AFTER INSERT ON attendance_corrections
  FOR EACH ROW EXECUTE FUNCTION app_apply_attendance_correction();

-- ── Exams ──────────────────────────────────────────────────────────────────────
ALTER TABLE exams ADD CONSTRAINT exams_dates CHECK (end_date >= start_date);

CREATE FUNCTION app_exam_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.grading_version_id <> OLD.grading_version_id THEN
    RAISE EXCEPTION 'an exam keeps the grading version it was created with' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER exams_guard BEFORE UPDATE ON exams FOR EACH ROW EXECUTE FUNCTION app_exam_guard();

-- Result workflow state machine (FR-058). PUBLISHED is terminal.
CREATE FUNCTION app_exam_class_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.result_status <> 'DRAFT' THEN RAISE EXCEPTION 'only draft exam classes can be removed' USING ERRCODE = '42501'; END IF;
    RETURN OLD;
  END IF;
  IF NEW.result_status IS DISTINCT FROM OLD.result_status THEN
    IF NOT ((OLD.result_status, NEW.result_status) IN (
        ('DRAFT'::"ResultStatus", 'REVIEWED'::"ResultStatus"), ('REVIEWED', 'APPROVED'), ('REVIEWED', 'DRAFT'),
        ('APPROVED', 'PUBLISHED'), ('APPROVED', 'DRAFT'))) THEN
      RAISE EXCEPTION 'result status cannot go from % to %', OLD.result_status, NEW.result_status USING ERRCODE = '42501';
    END IF;
    IF NEW.result_status = 'REVIEWED' AND (NEW.results_computed_at IS NULL OR NEW.results_computed_at < COALESCE(NEW.marks_changed_at, '-infinity')) THEN
      RAISE EXCEPTION 'results must be recomputed after the latest mark change' USING ERRCODE = '23514', CONSTRAINT = 'results_stale';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER exam_classes_guard BEFORE UPDATE OR DELETE ON exam_classes FOR EACH ROW EXECUTE FUNCTION app_exam_class_guard();

-- Exam structure (subjects/components) is editable only while DRAFT and before any marks.
CREATE FUNCTION app_exam_structure_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st "ResultStatus"; has_marks boolean := false;
BEGIN
  IF TG_TABLE_NAME = 'exam_subjects' THEN
    SELECT result_status INTO st FROM exam_classes WHERE id = COALESCE(NEW.exam_class_id, OLD.exam_class_id);
  ELSE
    SELECT ec.result_status INTO st FROM exam_subjects es JOIN exam_classes ec ON ec.id = es.exam_class_id
     WHERE es.id = COALESCE(NEW.exam_subject_id, OLD.exam_subject_id);
    IF TG_OP <> 'INSERT' THEN SELECT EXISTS (SELECT 1 FROM marks WHERE component_id = OLD.id) INTO has_marks; END IF;
  END IF;
  -- st IS NULL while a draft exam is being deleted by cascade.
  IF st IS NOT NULL AND st <> 'DRAFT' THEN RAISE EXCEPTION 'exam structure is locked once results leave draft' USING ERRCODE = '42501'; END IF;
  IF has_marks AND (TG_OP = 'DELETE' OR NEW.max_marks <> OLD.max_marks OR NEW.weight <> OLD.weight OR NEW.pass_marks IS DISTINCT FROM OLD.pass_marks) THEN
    RAISE EXCEPTION 'components with entered marks cannot be changed' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER exam_subjects_guard BEFORE INSERT OR UPDATE OR DELETE ON exam_subjects FOR EACH ROW EXECUTE FUNCTION app_exam_structure_guard();
CREATE TRIGGER assessment_components_guard BEFORE INSERT OR UPDATE OR DELETE ON assessment_components FOR EACH ROW EXECUTE FUNCTION app_exam_structure_guard();

ALTER TABLE assessment_components ADD CONSTRAINT assessment_components_values
  CHECK (max_marks > 0 AND weight > 0 AND weight <= 100 AND (pass_marks IS NULL OR pass_marks BETWEEN 0 AND max_marks));

-- ── Marks (FR-055/056/059) ─────────────────────────────────────────────────────
ALTER TABLE marks ADD CONSTRAINT marks_value_nonneg CHECK (value IS NULL OR value >= 0);
ALTER TABLE marks ADD CONSTRAINT marks_absent_has_no_value CHECK (NOT is_absent OR value IS NULL);

CREATE FUNCTION app_marks_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cls record; mx numeric; sid uuid := COALESCE(NEW.student_id, OLD.student_id);
BEGIN
  SELECT ec.id, ec.result_status, ac.max_marks INTO cls
    FROM assessment_components ac JOIN exam_subjects es ON es.id = ac.exam_subject_id JOIN exam_classes ec ON ec.id = es.exam_class_id
   WHERE ac.id = COALESCE(NEW.component_id, OLD.component_id);
  IF TG_OP <> 'DELETE' AND NEW.value IS NOT NULL AND NEW.value > cls.max_marks THEN
    RAISE EXCEPTION 'mark % exceeds the maximum %', NEW.value, cls.max_marks USING ERRCODE = '23514', CONSTRAINT = 'marks_within_max';
  END IF;
  IF cls.result_status = 'DRAFT' THEN
    UPDATE exam_classes SET marks_changed_at = clock_timestamp() WHERE id = cls.id;
  ELSIF NOT (cls.result_status = 'PUBLISHED' AND EXISTS (
          SELECT 1 FROM result_revisions r WHERE r.exam_class_id = cls.id AND r.student_id = sid AND app_row_in_current_tx(r.xmin))) THEN
    RAISE EXCEPTION 'marks are locked for this class (status %)', cls.result_status USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER marks_guard BEFORE INSERT OR UPDATE OR DELETE ON marks FOR EACH ROW EXECUTE FUNCTION app_marks_guard();

-- ── Results (FR-057/059) ───────────────────────────────────────────────────────
ALTER TABLE results ADD CONSTRAINT results_values CHECK (gpa >= 0 AND percentage BETWEEN 0 AND 100 AND total_obtained <= total_full);

CREATE FUNCTION app_results_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st "ResultStatus"; ec uuid := COALESCE(NEW.exam_class_id, OLD.exam_class_id); sid uuid := COALESCE(NEW.student_id, OLD.student_id);
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.grading_version_id <> OLD.grading_version_id THEN
    RAISE EXCEPTION 'a result keeps its grading version' USING ERRCODE = '42501';
  END IF;
  SELECT result_status INTO st FROM exam_classes WHERE id = ec;
  IF st = 'DRAFT' THEN RETURN COALESCE(NEW, OLD); END IF;
  IF st = 'PUBLISHED' AND TG_OP = 'UPDATE' AND EXISTS (
       SELECT 1 FROM result_revisions r WHERE r.result_id = NEW.id AND app_row_in_current_tx(r.xmin)) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'results are frozen (status %); published results change only through a revision', st USING ERRCODE = '42501';
END $$;
CREATE TRIGGER results_guard BEFORE INSERT OR UPDATE OR DELETE ON results FOR EACH ROW EXECUTE FUNCTION app_results_guard();

-- Results always use the exam's pinned grading version.
CREATE FUNCTION app_results_version_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.grading_version_id <> (SELECT e.grading_version_id FROM exam_classes ec JOIN exams e ON e.id = ec.exam_id WHERE ec.id = NEW.exam_class_id) THEN
    RAISE EXCEPTION 'result must use the exam''s pinned grading version' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER results_version_check BEFORE INSERT ON results FOR EACH ROW EXECUTE FUNCTION app_results_version_check();

-- ── Grants ─────────────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shikkhadesk_app') THEN
    GRANT EXECUTE ON FUNCTION app_row_in_current_tx(xid) TO shikkhadesk_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      attendance_sessions, attendance_records, exams, exam_classes, exam_subjects, assessment_components, marks, results
      TO shikkhadesk_app;
    GRANT SELECT, INSERT ON attendance_corrections, result_revisions TO shikkhadesk_app;   -- append-only
  ELSE
    RAISE NOTICE 'role shikkhadesk_app missing — grants skipped (fail closed)';
  END IF;
END $$;
