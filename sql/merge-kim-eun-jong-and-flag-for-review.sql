-- ═══════════════════════════════════════════════════════════════════
-- Kim Eun Jong: one child, one record · Flag same-name students for review
-- ═══════════════════════════════════════════════════════════════════
-- Part 1 merges Kim Eun Jong's two records. Part 2 flags the students whose
-- Fall 2025 report card is in question, so their teachers can check before
-- anything is moved. sql/fix-fall2025-same-names.sql is NOT run yet; run it
-- (or the parts teachers confirm) after the check.

-- Part 1: Kim Eun Jong (김은종, grade 3)
--   keep        c764d70b-dbc8-486a-8a54-7970521da95d  Camellia, 솔반 #28 (his real seat)
--   deactivate  59313190-04b3-47fc-adbe-be0fcfd87594  Unplaced, 솔반 #100 (made 2026-10-07, empty)
-- Anything at all on the empty record is moved to the real one first, in
-- every table that points at a student. All-or-nothing.
DO $$
DECLARE
  keep UUID := 'c764d70b-dbc8-486a-8a54-7970521da95d';
  dup  UUID := '59313190-04b3-47fc-adbe-be0fcfd87594';
  r RECORD; n INT; total INT := 0;
BEGIN
  IF (SELECT COUNT(*) FROM students WHERE id IN (keep, dup) AND korean_name = '김은종' AND grade = 3 AND is_active) <> 2 THEN
    RAISE EXCEPTION 'The two Kim Eun Jong records are not as expected; nothing changed.';
  END IF;
  FOR r IN
    SELECT c.conrelid::regclass AS tbl, a.attname AS col
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    WHERE c.contype = 'f' AND c.confrelid = 'students'::regclass AND array_length(c.conkey, 1) = 1
  LOOP
    EXECUTE format('UPDATE %s SET %I = $1 WHERE %I = $2', r.tbl, r.col, r.col) USING keep, dup;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n > 0 THEN RAISE NOTICE 'Moved % row(s) in %', n, r.tbl; total := total + n; END IF;
  END LOOP;
  UPDATE students
  SET is_active = false,
      notes = concat_ws(E'\n', NULLIF(notes, ''), 'Inactive 2026-12-02: duplicate record of Kim Eun Jong (Camellia, 솔반 #28).'),
      updated_at = now()
  WHERE id = dup;
  RAISE NOTICE 'Kim Eun Jong merged: % row(s) moved, empty record deactivated.', total;
END $$;

-- Part 2: flag for review. Each student gets the Review badge on the
-- Students page and a line in their notes saying what to check, which the
-- student's page shows at the top. Teachers clear it with "Mark reviewed".
-- Safe to run twice (a student already flagged this way is skipped).
WITH flag(id, reason) AS (VALUES
  ('6dfb2392-d4b3-440e-a564-ec1aea862c57'::uuid,  -- Kim Woo Bin, G3 Sunflower
   'The Fall 2025 report card on this record (scores 86–89, behavior B+, comment about joining Marigold class and the Halloween story "The Blood House") matches Kim Woo Bin (Bin)''s grades in last year''s file, not this child''s. His own Fall 2025 scores in the file: reading 72.2, phonics 74.5, writing 69.4, speaking 73.2, language 69.2. Please check which Woo Bin this report card belongs to.'),
  ('a704c3a5-1699-4232-83bf-38b620b94a74'::uuid,  -- Kim Woo Bin (Bin), G3 Marigold
   'No Fall 2025 report card on this record. The one on the other Kim Woo Bin (G3 Sunflower) matches Bin''s grades in last year''s file: reading 86.2, phonics 88.9, writing 86.2, speaking 89.1, language 86.9, with a comment about joining Marigold class and the story "The Blood House". Please check whether it is Bin''s.'),
  ('70d98c32-c830-415f-a3ff-aa20121e1d27'::uuid,  -- Lee Ji Ahn (Danielle), G2 Sunflower
   'The Fall 2025 report card on this record (behavior A+, comment about strong speaking and listening and practising phonics with Elkonin boxes) matches the grade-3 Lee Ji Ahn''s grades in last year''s file, not Danielle''s. Danielle''s own Fall 2025 scores in the file: reading 29.5, phonics 82.4, writing 52.1, speaking 78.1, language 80.5. Please check whose report card this is.'),
  ('3125cd5d-f9a0-4dbc-84a2-3d3f63084f6f'::uuid,  -- Lee Ji Ahn, G3 Camellia
   'No Fall 2025 report card on this record. The one on Lee Ji Ahn (Danielle, G2 Sunflower) matches this child''s grades in last year''s file: reading 68.0, phonics 72.0, writing 86.0, speaking 89.2, language 83.9, behavior A+. Please check whether it is hers.'),
  ('cd5d3149-f8d9-48d9-b61c-bfbce51a801f'::uuid,  -- Lee Hyun Jun, G4 Sunflower
   'No Fall 2025 report card on this record. Last year''s file has, for the grade-4 Lee Hyun Jun: reading 77.0, phonics 78.1, writing 75.4, speaking 77.5, language 72.6. Please check these are his.'),
  ('b2fbeb84-6b5b-4333-a26b-42d5091dd428'::uuid,  -- Kim Ha Jin (Leo), G2 Marigold
   'No Fall 2025 report card on this record. Last year''s file has, for the Kim Ha Jin (Leo) who was in Snapdragon: reading 70.9, phonics 69.2, writing 70.6, speaking 75.8, language 78.7. Please check these are his.'),
  ('39e1e790-b722-4447-afba-804b23f6c90d'::uuid,  -- Park Seo Joon, G2 Sunflower
   'His Fall 2025 report card and two 2025 reading records were on the grade-1 Park Seo Joon''s record and were moved here on 2 Dec 2026. The Fall 2025 comment was edited in June while it was on the other child; please check it describes him.')
)
UPDATE students s
SET needs_review = true,
    notes = concat_ws(E'\n', NULLIF(s.notes, ''), '⚠️ Needs review (Dec 2026): ' || f.reason),
    updated_at = now()
FROM flag f
WHERE s.id = f.id
  AND COALESCE(s.notes, '') NOT LIKE '%⚠️ Needs review (Dec 2026)%'
RETURNING s.english_name, s.grade, s.english_class;
