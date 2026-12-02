-- ═══════════════════════════════════════════════════════════════════
-- Fall 2025 report-card grades for same-named students
-- ═══════════════════════════════════════════════════════════════════
-- sql/check-fall2025-owners.sql compared each same-named student's Fall
-- 2025 semester grades with the Fall 2025 grade-average file
-- (supabase/migration-fall2025-grades-part1/2.sql, labelled by this year's
-- grade). It found:
--
--   Kim Woo Bin (Sunflower, G3)    holds Kim Woo Bin (Bin)'s scores; his own are missing
--   Kim Woo Bin (Bin) (Marigold)   has none
--   Lee Ji Ahn (Danielle) (G2)     holds the grade-3 Lee Ji Ahn's scores; her own are missing
--   Lee Ji Ahn (Camellia, G3)      has none
--   Lee Hyun Jun (Sunflower, G4)   has none
--   Kim Ha Jin (Leo) (Marigold)    has none (step 4, only once confirmed)
--
-- Step 2 moves the misplaced grades to the right child and fills the
-- missing ones from the file. All-or-nothing: if anything is not as
-- expected, nothing changes and the error says why. Comments are not moved
-- automatically: read them in step 1 and use step 3 if needed.

-- Step 1 (read-only): what these records hold for Fall 2025 now.
WITH who(id, label) AS (VALUES
  ('6dfb2392-d4b3-440e-a564-ec1aea862c57'::uuid, 'Kim Woo Bin · G3 Sunflower'),
  ('a704c3a5-1699-4232-83bf-38b620b94a74'::uuid, 'Kim Woo Bin (Bin) · G3 Marigold'),
  ('70d98c32-c830-415f-a3ff-aa20121e1d27'::uuid, 'Lee Ji Ahn (Danielle) · G2 Sunflower'),
  ('3125cd5d-f9a0-4dbc-84a2-3d3f63084f6f'::uuid, 'Lee Ji Ahn · G3 Camellia'),
  ('cd5d3149-f8d9-48d9-b61c-bfbce51a801f'::uuid, 'Lee Hyun Jun · G4 Sunflower'),
  ('36d615db-abbc-4c2a-a44d-76eea376fc31'::uuid, 'Kim Ha Jin (Leo) · G2 Sunflower'),
  ('b2fbeb84-6b5b-4333-a26b-42d5091dd428'::uuid, 'Kim Ha Jin (Leo) · G2 Marigold')),
fall25 AS (SELECT id FROM semesters WHERE name = 'Fall 2025' AND academic_year = '2025-2026')
SELECT w.label, 'grades' AS kind,
       string_agg(sg.domain || ' ' || COALESCE(COALESCE(sg.final_grade, sg.calculated_grade)::text, sg.behavior_grade, 'blank'), ', ' ORDER BY sg.domain) AS detail
FROM who w LEFT JOIN semester_grades sg ON sg.student_id = w.id AND sg.semester_id IN (SELECT id FROM fall25)
GROUP BY w.label
UNION ALL
SELECT w.label, 'comment', c.text
FROM who w JOIN comments c ON c.student_id = w.id AND c.semester_id IN (SELECT id FROM fall25)
ORDER BY 1, 2;

-- Step 2: fix Kim Woo Bin, Lee Ji Ahn and Lee Hyun Jun.
DO $$
DECLARE
  sem UUID;
  woobin      UUID := '6dfb2392-d4b3-440e-a564-ec1aea862c57';  -- Kim Woo Bin, G3 Sunflower
  woobin_bin  UUID := 'a704c3a5-1699-4232-83bf-38b620b94a74';  -- Kim Woo Bin (Bin), G3 Marigold
  danielle    UUID := '70d98c32-c830-415f-a3ff-aa20121e1d27';  -- Lee Ji Ahn (Danielle), G2 Sunflower
  jiahn_g3    UUID := '3125cd5d-f9a0-4dbc-84a2-3d3f63084f6f';  -- Lee Ji Ahn, G3 Camellia
  hyunjun_g4  UUID := 'cd5d3149-f8d9-48d9-b61c-bfbce51a801f';  -- Lee Hyun Jun, G4 Sunflower
  n INT;
BEGIN
  SELECT id INTO sem FROM semesters WHERE name = 'Fall 2025' AND academic_year = '2025-2026';
  IF sem IS NULL THEN RAISE EXCEPTION 'Fall 2025 semester not found; nothing changed.'; END IF;
  IF (SELECT COUNT(*) FROM students WHERE is_active AND (
        (id IN (woobin, woobin_bin) AND korean_name = '김우빈' AND grade = 3) OR
        (id = danielle AND korean_name = '이지안' AND grade = 2) OR
        (id = jiahn_g3 AND korean_name = '이지안' AND grade = 3) OR
        (id = hyunjun_g4 AND korean_name = '이현준' AND grade = 4))) <> 5 THEN
    RAISE EXCEPTION 'The students are not as expected; nothing changed.';
  END IF;
  IF EXISTS (SELECT 1 FROM semester_grades WHERE semester_id = sem AND student_id IN (woobin_bin, jiahn_g3, hyunjun_g4)) THEN
    RAISE EXCEPTION 'Bin, grade-3 Lee Ji Ahn or grade-4 Lee Hyun Jun already has Fall 2025 grades; nothing changed.';
  END IF;

  -- Kim Woo Bin: Bin's grades go to Bin; the Sunflower boy gets his own from the file.
  UPDATE semester_grades SET student_id = woobin_bin WHERE student_id = woobin AND semester_id = sem;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n NOT BETWEEN 5 AND 6 THEN RAISE EXCEPTION 'Kim Woo Bin: expected 5 or 6 rows to move, found %; nothing changed.', n; END IF;
  INSERT INTO semester_grades (student_id, semester_id, domain, final_grade) VALUES
    (woobin, sem, 'reading', 72.2), (woobin, sem, 'phonics', 74.5), (woobin, sem, 'writing', 69.4),
    (woobin, sem, 'speaking', 73.2), (woobin, sem, 'language', 69.2);

  -- Lee Ji Ahn: the grade-3 girl's grades go to her; Danielle gets her own from the file.
  UPDATE semester_grades SET student_id = jiahn_g3 WHERE student_id = danielle AND semester_id = sem;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n NOT BETWEEN 5 AND 6 THEN RAISE EXCEPTION 'Lee Ji Ahn: expected 5 or 6 rows to move, found %; nothing changed.', n; END IF;
  INSERT INTO semester_grades (student_id, semester_id, domain, final_grade) VALUES
    (danielle, sem, 'reading', 29.5), (danielle, sem, 'phonics', 82.4), (danielle, sem, 'writing', 52.1),
    (danielle, sem, 'speaking', 78.1), (danielle, sem, 'language', 80.5);

  -- Lee Hyun Jun (grade 4): his grades from the file.
  INSERT INTO semester_grades (student_id, semester_id, domain, final_grade) VALUES
    (hyunjun_g4, sem, 'reading', 77.0), (hyunjun_g4, sem, 'phonics', 78.1), (hyunjun_g4, sem, 'writing', 75.4),
    (hyunjun_g4, sem, 'speaking', 77.5), (hyunjun_g4, sem, 'language', 72.6);

  RAISE NOTICE 'Done: Kim Woo Bin and Lee Ji Ahn grades swapped to the right child, missing ones filled for Kim Woo Bin, Danielle and Lee Hyun Jun (G4).';
END $$;
-- Afterwards, run sql/check-fall2025-owners.sql again: every one of these should say (5/5) for their own name.

-- Step 3 (only if step 1 showed a Fall 2025 comment that is about the other child):
-- move it the same way. Uncomment the line you need.
-- UPDATE comments SET student_id = 'a704c3a5-1699-4232-83bf-38b620b94a74' WHERE student_id = '6dfb2392-d4b3-440e-a564-ec1aea862c57' AND semester_id = (SELECT id FROM semesters WHERE name = 'Fall 2025' AND academic_year = '2025-2026');  -- Kim Woo Bin → Bin
-- UPDATE comments SET student_id = '3125cd5d-f9a0-4dbc-84a2-3d3f63084f6f' WHERE student_id = '70d98c32-c830-415f-a3ff-aa20121e1d27' AND semester_id = (SELECT id FROM semesters WHERE name = 'Fall 2025' AND academic_year = '2025-2026');  -- Danielle → grade-3 Lee Ji Ahn

-- Step 4 (only once confirmed): Kim Ha Jin (Leo).
-- The Sunflower Leo holds the scores of the Leo who was NOT in Snapdragon
-- in 2025; the Marigold Leo has none. Run this only if the Marigold Leo is
-- the one who was in Snapdragon last year. If it was the Sunflower Leo,
-- don't run it; ask for a swap instead.
-- INSERT INTO semester_grades (student_id, semester_id, domain, final_grade)
-- SELECT 'b2fbeb84-6b5b-4333-a26b-42d5091dd428', s.id, v.domain, v.score
-- FROM semesters s, (VALUES ('reading', 70.9), ('phonics', 69.2), ('writing', 70.6), ('speaking', 75.8), ('language', 78.7)) v(domain, score)
-- WHERE s.name = 'Fall 2025' AND s.academic_year = '2025-2026';
