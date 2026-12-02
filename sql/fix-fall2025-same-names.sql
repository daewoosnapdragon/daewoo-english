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
--   Kim Ha Jin (Leo) (Marigold)    has none (he was the Leo in Snapdragon last year)
--
-- Checked and confirmed on 2 Dec 2026: the Woo Bin who was in Marigold and
-- wrote "The Blood House" is Bin; the Elkonin-boxes comment is the grade-3
-- Lee Ji Ahn's; the file's scores for grade-4 Lee Hyun Jun and for the
-- Snapdragon Leo are theirs.
--
-- Step 2 moves the misplaced report cards (grades, behavior grade and
-- comment) to the right child and fills the missing scores from the file.
-- All-or-nothing: if anything is not as expected, nothing changes and the
-- error says why.
--
-- RUN LOG (2 Dec 2026): an earlier version of step 2 already ran — it moved
-- the Kim Woo Bin and Lee Ji Ahn grades and filled the Sunflower Kim Woo
-- Bin, Danielle and grade-4 Lee Hyun Jun. Step 2 below now stops on its
-- guard. Only step 2b (the two comments and the Marigold Leo) was left.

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

-- Step 2: fix Kim Woo Bin, Lee Ji Ahn, Lee Hyun Jun and Kim Ha Jin.
DO $$
DECLARE
  sem UUID;
  woobin      UUID := '6dfb2392-d4b3-440e-a564-ec1aea862c57';  -- Kim Woo Bin, G3 Sunflower
  woobin_bin  UUID := 'a704c3a5-1699-4232-83bf-38b620b94a74';  -- Kim Woo Bin (Bin), G3 Marigold
  danielle    UUID := '70d98c32-c830-415f-a3ff-aa20121e1d27';  -- Lee Ji Ahn (Danielle), G2 Sunflower
  jiahn_g3    UUID := '3125cd5d-f9a0-4dbc-84a2-3d3f63084f6f';  -- Lee Ji Ahn, G3 Camellia
  hyunjun_g4  UUID := 'cd5d3149-f8d9-48d9-b61c-bfbce51a801f';  -- Lee Hyun Jun, G4 Sunflower
  leo_mari    UUID := 'b2fbeb84-6b5b-4333-a26b-42d5091dd428';  -- Kim Ha Jin (Leo), G2 Marigold
  n INT;
BEGIN
  SELECT id INTO sem FROM semesters WHERE name = 'Fall 2025' AND academic_year = '2025-2026';
  IF sem IS NULL THEN RAISE EXCEPTION 'Fall 2025 semester not found; nothing changed.'; END IF;
  IF (SELECT COUNT(*) FROM students WHERE is_active AND (
        (id IN (woobin, woobin_bin) AND korean_name = '김우빈' AND grade = 3) OR
        (id = danielle AND korean_name = '이지안' AND grade = 2) OR
        (id = jiahn_g3 AND korean_name = '이지안' AND grade = 3) OR
        (id = hyunjun_g4 AND korean_name = '이현준' AND grade = 4) OR
        (id = leo_mari AND korean_name = '김하진' AND grade = 2))) <> 6 THEN
    RAISE EXCEPTION 'The students are not as expected; nothing changed.';
  END IF;
  IF EXISTS (SELECT 1 FROM semester_grades WHERE semester_id = sem AND student_id IN (woobin_bin, jiahn_g3, hyunjun_g4, leo_mari)) THEN
    RAISE EXCEPTION 'Bin, grade-3 Lee Ji Ahn, grade-4 Lee Hyun Jun or the Marigold Leo already has Fall 2025 grades; nothing changed.';
  END IF;
  IF EXISTS (SELECT 1 FROM comments WHERE semester_id = sem AND student_id IN (woobin_bin, jiahn_g3)) THEN
    RAISE EXCEPTION 'Bin or grade-3 Lee Ji Ahn already has a Fall 2025 comment; nothing changed.';
  END IF;

  -- Kim Woo Bin: Bin's grades go to Bin; the Sunflower boy gets his own from the file.
  UPDATE semester_grades SET student_id = woobin_bin WHERE student_id = woobin AND semester_id = sem;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n NOT BETWEEN 5 AND 6 THEN RAISE EXCEPTION 'Kim Woo Bin: expected 5 or 6 rows to move, found %; nothing changed.', n; END IF;
  UPDATE comments SET student_id = woobin_bin WHERE student_id = woobin AND semester_id = sem;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Kim Woo Bin: expected 1 comment to move, found %; nothing changed.', n; END IF;
  INSERT INTO semester_grades (student_id, semester_id, domain, final_grade) VALUES
    (woobin, sem, 'reading', 72.2), (woobin, sem, 'phonics', 74.5), (woobin, sem, 'writing', 69.4),
    (woobin, sem, 'speaking', 73.2), (woobin, sem, 'language', 69.2);

  -- Lee Ji Ahn: the grade-3 girl's grades go to her; Danielle gets her own from the file.
  UPDATE semester_grades SET student_id = jiahn_g3 WHERE student_id = danielle AND semester_id = sem;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n NOT BETWEEN 5 AND 6 THEN RAISE EXCEPTION 'Lee Ji Ahn: expected 5 or 6 rows to move, found %; nothing changed.', n; END IF;
  UPDATE comments SET student_id = jiahn_g3 WHERE student_id = danielle AND semester_id = sem;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Lee Ji Ahn: expected 1 comment to move, found %; nothing changed.', n; END IF;
  INSERT INTO semester_grades (student_id, semester_id, domain, final_grade) VALUES
    (danielle, sem, 'reading', 29.5), (danielle, sem, 'phonics', 82.4), (danielle, sem, 'writing', 52.1),
    (danielle, sem, 'speaking', 78.1), (danielle, sem, 'language', 80.5);

  -- Lee Hyun Jun (grade 4): his grades from the file.
  INSERT INTO semester_grades (student_id, semester_id, domain, final_grade) VALUES
    (hyunjun_g4, sem, 'reading', 77.0), (hyunjun_g4, sem, 'phonics', 78.1), (hyunjun_g4, sem, 'writing', 75.4),
    (hyunjun_g4, sem, 'speaking', 77.5), (hyunjun_g4, sem, 'language', 72.6);

  -- Kim Ha Jin (Leo), Marigold: his grades from the file (filed under the Snapdragon Leo).
  INSERT INTO semester_grades (student_id, semester_id, domain, final_grade) VALUES
    (leo_mari, sem, 'reading', 70.9), (leo_mari, sem, 'phonics', 69.2), (leo_mari, sem, 'writing', 70.6),
    (leo_mari, sem, 'speaking', 75.8), (leo_mari, sem, 'language', 78.7);

  RAISE NOTICE 'Done: Bin and grade-3 Lee Ji Ahn have their report cards back; Fall 2025 scores filled for the Sunflower Kim Woo Bin, Danielle, grade-4 Lee Hyun Jun and the Marigold Leo.';
END $$;
-- Afterwards, run sql/check-fall2025-owners.sql again: every one of these should say (5/5) for their own name.

-- Step 2b: what was left after the earlier step 2 ran.
DO $$
DECLARE
  sem UUID;
  woobin      UUID := '6dfb2392-d4b3-440e-a564-ec1aea862c57';  -- Kim Woo Bin, G3 Sunflower
  woobin_bin  UUID := 'a704c3a5-1699-4232-83bf-38b620b94a74';  -- Kim Woo Bin (Bin), G3 Marigold
  danielle    UUID := '70d98c32-c830-415f-a3ff-aa20121e1d27';  -- Lee Ji Ahn (Danielle), G2 Sunflower
  jiahn_g3    UUID := '3125cd5d-f9a0-4dbc-84a2-3d3f63084f6f';  -- Lee Ji Ahn, G3 Camellia
  leo_mari    UUID := 'b2fbeb84-6b5b-4333-a26b-42d5091dd428';  -- Kim Ha Jin (Leo), G2 Marigold
  n INT;
BEGIN
  SELECT id INTO sem FROM semesters WHERE name = 'Fall 2025' AND academic_year = '2025-2026';
  IF sem IS NULL THEN RAISE EXCEPTION 'Fall 2025 semester not found; nothing changed.'; END IF;
  IF EXISTS (SELECT 1 FROM comments WHERE semester_id = sem AND student_id IN (woobin_bin, jiahn_g3)) THEN
    RAISE EXCEPTION 'Bin or grade-3 Lee Ji Ahn already has a Fall 2025 comment; nothing changed.';
  END IF;
  IF EXISTS (SELECT 1 FROM semester_grades WHERE semester_id = sem AND student_id = leo_mari) THEN
    RAISE EXCEPTION 'The Marigold Leo already has Fall 2025 grades; nothing changed.';
  END IF;

  UPDATE comments SET student_id = woobin_bin WHERE student_id = woobin AND semester_id = sem;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Kim Woo Bin: expected 1 comment to move, found %; nothing changed.', n; END IF;

  UPDATE comments SET student_id = jiahn_g3 WHERE student_id = danielle AND semester_id = sem;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Lee Ji Ahn: expected 1 comment to move, found %; nothing changed.', n; END IF;

  INSERT INTO semester_grades (student_id, semester_id, domain, final_grade) VALUES
    (leo_mari, sem, 'reading', 70.9), (leo_mari, sem, 'phonics', 69.2), (leo_mari, sem, 'writing', 70.6),
    (leo_mari, sem, 'speaking', 75.8), (leo_mari, sem, 'language', 78.7);

  RAISE NOTICE 'Done: comments moved to Bin and grade-3 Lee Ji Ahn; Fall 2025 scores added for the Marigold Leo.';
END $$;
