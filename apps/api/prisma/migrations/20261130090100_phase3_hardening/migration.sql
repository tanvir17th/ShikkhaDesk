-- ════════════════════════════════════════════════════════════════════════════════
-- ShikkhaDesk 0004 — Phase 3 integrity + isolation
--   • tenant isolation for every new table (same contract as 0002)
--   • non-overlapping academic years / terms / teacher allocations (EXCLUDE … USING gist)
--   • immutable enrollment history (BR-004), frozen published grading versions (BR-005)
--   • append-only student status history (FR-028)
--   • trigram search indexes for the student/staff directories
-- Requires extensions btree_gist + pg_trgm (available on all major managed Postgres).
-- ════════════════════════════════════════════════════════════════════════════════

CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ── Isolation for every new tenant-owned table ─────────────────────────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'file_assets', 'tenant_counters', 'departments', 'academic_years', 'terms', 'classes',
    'sections', 'subjects', 'class_subjects', 'grading_scales', 'grading_scale_versions',
    'grade_bands', 'employees', 'teachers', 'teacher_assignments', 'students',
    'student_status_history', 'emergency_contacts', 'guardians', 'student_guardians',
    'enrollments', 'import_jobs'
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

-- ── Generic append-only guard ──────────────────────────────────────────────────
CREATE FUNCTION app_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = '42501';
END $$;

-- ── Academic calendar (FR-020) ─────────────────────────────────────────────────
ALTER TABLE academic_years ADD CONSTRAINT academic_years_range_valid CHECK (end_date > start_date);
ALTER TABLE academic_years ADD CONSTRAINT academic_years_no_overlap
  EXCLUDE USING gist (tenant_id WITH =, institution_id WITH =, daterange(start_date, end_date, '[]') WITH &&);
CREATE UNIQUE INDEX academic_years_one_current ON academic_years (tenant_id, institution_id) WHERE is_current;

ALTER TABLE terms ADD CONSTRAINT terms_range_valid CHECK (end_date > start_date);
ALTER TABLE terms ADD CONSTRAINT terms_no_overlap
  EXCLUDE USING gist (tenant_id WITH =, academic_year_id WITH =, daterange(start_date, end_date, '[]') WITH &&);

CREATE FUNCTION app_term_within_year() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE y record;
BEGIN
  SELECT start_date, end_date INTO y FROM academic_years WHERE id = NEW.academic_year_id AND tenant_id = NEW.tenant_id;
  IF NEW.start_date < y.start_date OR NEW.end_date > y.end_date THEN
    RAISE EXCEPTION 'term must fall within its academic year' USING ERRCODE = '23514', CONSTRAINT = 'terms_within_year';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER terms_within_year BEFORE INSERT OR UPDATE ON terms FOR EACH ROW EXECUTE FUNCTION app_term_within_year();

-- ── Grading (FR-022, BR-005): published versions are frozen ────────────────────
ALTER TABLE grade_bands ADD CONSTRAINT grade_bands_values CHECK (min_percent BETWEEN 0 AND 100 AND grade_point >= 0);
ALTER TABLE grading_scales ADD CONSTRAINT grading_scales_max_gp CHECK (max_grade_point > 0);

CREATE FUNCTION app_grade_bands_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s "GradingVersionStatus";
BEGIN
  SELECT status INTO s FROM grading_scale_versions WHERE id = COALESCE(NEW.version_id, OLD.version_id);
  -- s IS NULL while a DRAFT version is being deleted (cascade); anything else must be DRAFT.
  IF s IS NOT NULL AND s <> 'DRAFT' THEN
    RAISE EXCEPTION 'grade bands of a published grading version cannot change' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER grade_bands_frozen BEFORE INSERT OR UPDATE OR DELETE ON grade_bands
  FOR EACH ROW EXECUTE FUNCTION app_grade_bands_frozen();

CREATE FUNCTION app_grading_version_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'DRAFT' THEN RAISE EXCEPTION 'only draft grading versions can be deleted' USING ERRCODE = '42501'; END IF;
    RETURN OLD;
  END IF;
  IF OLD.status = 'PUBLISHED' AND NOT (NEW.status = 'RETIRED'
       AND NEW.effective_from = OLD.effective_from AND NEW.version = OLD.version
       AND NEW.notes IS NOT DISTINCT FROM OLD.notes) THEN
    RAISE EXCEPTION 'a published grading version can only be retired' USING ERRCODE = '42501';
  END IF;
  IF OLD.status = 'RETIRED' THEN RAISE EXCEPTION 'a retired grading version is frozen' USING ERRCODE = '42501'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER grading_versions_guard BEFORE UPDATE OR DELETE ON grading_scale_versions
  FOR EACH ROW EXECUTE FUNCTION app_grading_version_guard();

-- ── Teacher allocations (FR-040) ───────────────────────────────────────────────
ALTER TABLE teacher_assignments ADD CONSTRAINT teacher_assignments_role_subject
  CHECK ((role = 'SUBJECT_TEACHER') = (subject_id IS NOT NULL));
ALTER TABLE teacher_assignments ADD CONSTRAINT teacher_assignments_dates
  CHECK (effective_to IS NULL OR effective_to >= effective_from);
-- One subject teacher per section+subject at any moment; one class teacher per section.
ALTER TABLE teacher_assignments ADD CONSTRAINT teacher_assignments_no_double_subject
  EXCLUDE USING gist (tenant_id WITH =, section_id WITH =, subject_id WITH =, daterange(effective_from, effective_to, '[]') WITH &&)
  WHERE (role = 'SUBJECT_TEACHER');
ALTER TABLE teacher_assignments ADD CONSTRAINT teacher_assignments_no_double_class_teacher
  EXCLUDE USING gist (tenant_id WITH =, section_id WITH =, daterange(effective_from, effective_to, '[]') WITH &&)
  WHERE (role = 'CLASS_TEACHER');

-- ── Students & guardians (FR-025–031) ──────────────────────────────────────────
ALTER TABLE students ADD CONSTRAINT students_birth_reg_format CHECK (birth_reg_no IS NULL OR birth_reg_no ~ '^\d{17}$');
CREATE INDEX students_name_trgm ON students USING gin (lower(full_name) gin_trgm_ops);
CREATE INDEX students_no_trgm ON students USING gin (lower(student_no) gin_trgm_ops);
CREATE INDEX employees_name_trgm ON employees USING gin (lower(full_name) gin_trgm_ops);
CREATE UNIQUE INDEX student_guardians_one_primary ON student_guardians (tenant_id, student_id) WHERE is_primary;

CREATE TRIGGER student_status_history_append_only BEFORE UPDATE OR DELETE ON student_status_history
  FOR EACH ROW EXECUTE FUNCTION app_append_only();

-- ── Enrollment history is immutable (BR-004) ───────────────────────────────────
ALTER TABLE enrollments ADD CONSTRAINT enrollments_dates CHECK (ended_on IS NULL OR ended_on >= enrolled_on);
ALTER TABLE enrollments ADD CONSTRAINT enrollments_active_open CHECK ((status = 'ACTIVE') = (ended_on IS NULL));
CREATE UNIQUE INDEX enrollments_one_active_per_student ON enrollments (tenant_id, student_id) WHERE status = 'ACTIVE';
CREATE UNIQUE INDEX enrollments_roll_unique ON enrollments (tenant_id, academic_year_id, section_id, roll_no)
  WHERE roll_no IS NOT NULL AND status = 'ACTIVE';

CREATE FUNCTION app_enrollment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'enrollment history cannot be deleted' USING ERRCODE = '42501';
  END IF;
  IF OLD.status <> 'ACTIVE' THEN
    RAISE EXCEPTION 'a closed enrollment is part of history and cannot change' USING ERRCODE = '42501';
  END IF;
  IF NEW.student_id <> OLD.student_id OR NEW.academic_year_id <> OLD.academic_year_id
     OR NEW.class_id <> OLD.class_id OR NEW.section_id <> OLD.section_id OR NEW.enrolled_on <> OLD.enrolled_on THEN
    RAISE EXCEPTION 'enrollment placement is immutable — close it and create a new enrollment' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER enrollments_guard BEFORE UPDATE OR DELETE ON enrollments
  FOR EACH ROW EXECUTE FUNCTION app_enrollment_guard();

ALTER TABLE file_assets ADD CONSTRAINT file_assets_size_positive CHECK (size_bytes > 0);

-- ── Grants ─────────────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shikkhadesk_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      file_assets, departments, academic_years, terms, classes, sections, subjects, class_subjects,
      grading_scales, grading_scale_versions, grade_bands, employees, teachers, teacher_assignments,
      students, emergency_contacts, guardians, student_guardians, import_jobs
      TO shikkhadesk_app;
    GRANT SELECT, INSERT, UPDATE ON enrollments, tenant_counters TO shikkhadesk_app;   -- no DELETE
    GRANT SELECT, INSERT ON student_status_history TO shikkhadesk_app;                  -- append-only
  ELSE
    RAISE NOTICE 'role shikkhadesk_app missing — grants skipped (fail closed)';
  END IF;
END $$;
