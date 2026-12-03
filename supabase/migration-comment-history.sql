-- ============================================================================
-- MIGRATION: Comment history
-- Run this in the Supabase SQL Editor. Safe to run again.
--
-- A comment is one row per student, semester and document, and every save
-- writes over it, so text replaced by mistake was gone. From the moment this
-- is run, the database keeps the text a comment had before it changed or was
-- deleted, whichever screen did it. The comment box lists these under
-- "Earlier versions" with "Put this back". It cannot bring back anything
-- replaced before it was run.
--
-- Comments save themselves as a teacher types, so one sitting is one version,
-- not one per keystroke. The text before a change is kept when:
--   · it was last saved more than ten minutes ago (a new sitting), or
--   · someone else is now changing it, or
--   · the change cuts it to less than half its length (a paste or Replace
--     over a comment written a minute ago), or
--   · the comment is deleted.
-- ============================================================================

CREATE TABLE IF NOT EXISTS comment_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  comment_id UUID,
  -- No foreign keys on student or semester: the rows here are written while
  -- a student's or semester's comments are being deleted.
  student_id UUID NOT NULL,
  semester_id UUID NOT NULL,
  report_type TEXT NOT NULL DEFAULT 'report_card',
  text TEXT NOT NULL,
  is_skipped BOOLEAN NOT NULL DEFAULT false,
  -- who last saved this text, and when
  written_by UUID,
  written_at TIMESTAMPTZ,
  -- who changed it, and when
  replaced_by UUID,
  replaced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- edited | deleted | put_back (the text that was in the box when an earlier version was put back)
  change TEXT NOT NULL DEFAULT 'edited'
);
CREATE INDEX IF NOT EXISTS idx_comment_history_lookup
  ON comment_history(student_id, semester_id, report_type, replaced_at DESC);

ALTER TABLE comment_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "comment_history_all" ON comment_history;
CREATE POLICY "comment_history_all" ON comment_history FOR ALL USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION keep_comment_history() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF coalesce(btrim(OLD.text), '') = '' THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'DELETE' THEN
    INSERT INTO comment_history (comment_id, student_id, semester_id, report_type, text, is_skipped, written_by, written_at, replaced_by, change)
    VALUES (OLD.id, OLD.student_id, OLD.semester_id, coalesce(OLD.report_type, 'report_card'), OLD.text, coalesce(OLD.is_skipped, false), OLD.created_by, OLD.updated_at, NULL, 'deleted');
    RETURN NULL;
  END IF;

  IF OLD.text IS NOT DISTINCT FROM NEW.text THEN
    RETURN NULL;
  END IF;

  IF OLD.updated_at IS NULL
     OR OLD.updated_at < now() - interval '10 minutes'
     OR OLD.created_by IS DISTINCT FROM NEW.created_by
     OR length(btrim(coalesce(NEW.text, ''))) * 2 < length(btrim(OLD.text)) THEN
    INSERT INTO comment_history (comment_id, student_id, semester_id, report_type, text, is_skipped, written_by, written_at, replaced_by, change)
    VALUES (OLD.id, OLD.student_id, OLD.semester_id, coalesce(OLD.report_type, 'report_card'), OLD.text, coalesce(OLD.is_skipped, false), OLD.created_by, OLD.updated_at, NEW.created_by, 'edited');
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS comments_keep_history ON comments;
CREATE TRIGGER comments_keep_history
  AFTER UPDATE OR DELETE ON comments
  FOR EACH ROW EXECUTE FUNCTION keep_comment_history();

NOTIFY pgrst, 'reload schema';
