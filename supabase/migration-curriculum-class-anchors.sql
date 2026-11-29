-- ============================================================================
-- MIGRATION: Class plans, where the class is (tap)
-- Run this in the Supabase SQL Editor. Safe to run again: it only adds.
--
-- One row per placement: the week a teacher tapped "We're on this now" on a
-- unit of that book's plan. Lesson plans can override it later; the app reads
-- it with the placement's plan. The table has the same open policy as every
-- other curriculum table here.
-- ============================================================================

CREATE TABLE IF NOT EXISTS curriculum_class_anchors (
  placement_id UUID PRIMARY KEY REFERENCES curriculum_placements(id) ON DELETE CASCADE,
  unit_id UUID NOT NULL,
  week_monday DATE NOT NULL,
  set_by UUID REFERENCES teachers(id) ON DELETE SET NULL,
  set_by_name TEXT NOT NULL DEFAULT '',
  set_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE curriculum_class_anchors ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "curriculum_class_anchors_all" ON curriculum_class_anchors;
CREATE POLICY "curriculum_class_anchors_all" ON curriculum_class_anchors FOR ALL USING (true) WITH CHECK (true);
