-- ============================================================================
-- MIGRATION: Books by class approvals
-- Run this in the Supabase SQL Editor. Safe to run again: it only adds.
--
-- One approval per English class and academic year. It holds a snapshot of the
-- class's books (every grade: book, term, Into Reading modules) at the time it
-- was approved, so Books by class can show what has changed since. The app only
-- offers Approve to the admin account and the Snapdragon teacher; the table has
-- the same open policy as every other table here.
-- ============================================================================

CREATE TABLE IF NOT EXISTS curriculum_class_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  english_class TEXT NOT NULL,
  academic_year TEXT NOT NULL,
  snapshot JSONB NOT NULL DEFAULT '[]',
  approved_by UUID REFERENCES teachers(id) ON DELETE SET NULL,
  approved_by_name TEXT NOT NULL DEFAULT '',
  approved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (english_class, academic_year)
);
ALTER TABLE curriculum_class_approvals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "curriculum_class_approvals_all" ON curriculum_class_approvals;
CREATE POLICY "curriculum_class_approvals_all" ON curriculum_class_approvals FOR ALL USING (true) WITH CHECK (true);
