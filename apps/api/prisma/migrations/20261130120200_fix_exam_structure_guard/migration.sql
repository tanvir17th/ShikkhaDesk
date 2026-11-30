-- 0008 — app_exam_structure_guard referenced NEW.max_marks in an expression that PL/pgSQL
-- also evaluates for exam_subjects (which has no such column). Component-only checks now
-- live inside the assessment_components branch.
CREATE OR REPLACE FUNCTION app_exam_structure_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st "ResultStatus";
BEGIN
  IF TG_TABLE_NAME = 'exam_subjects' THEN
    SELECT result_status INTO st FROM exam_classes WHERE id = COALESCE(NEW.exam_class_id, OLD.exam_class_id);
  ELSE
    SELECT ec.result_status INTO st FROM exam_subjects es JOIN exam_classes ec ON ec.id = es.exam_class_id
     WHERE es.id = COALESCE(NEW.exam_subject_id, OLD.exam_subject_id);
    IF TG_OP <> 'INSERT' AND EXISTS (SELECT 1 FROM marks WHERE component_id = OLD.id) THEN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'components with entered marks cannot be changed' USING ERRCODE = '42501';
      ELSIF NEW.max_marks <> OLD.max_marks OR NEW.weight <> OLD.weight OR NEW.pass_marks IS DISTINCT FROM OLD.pass_marks THEN
        RAISE EXCEPTION 'components with entered marks cannot be changed' USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  -- st IS NULL while a draft exam is being deleted by cascade.
  IF st IS NOT NULL AND st <> 'DRAFT' THEN
    RAISE EXCEPTION 'exam structure is locked once results leave draft' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
