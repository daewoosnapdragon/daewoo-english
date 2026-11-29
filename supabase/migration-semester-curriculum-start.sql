-- ============================================================================
-- MIGRATION: Curriculum start date per semester
-- Run once in the Supabase SQL Editor.
-- The term can start before the books do (level testing first). When this date
-- is set in Settings, the curriculum plans count the weeks before it as weeks
-- with no book teaching. Blank means the books start with the term.
-- ============================================================================

ALTER TABLE semesters ADD COLUMN IF NOT EXISTS curriculum_start_date DATE;
