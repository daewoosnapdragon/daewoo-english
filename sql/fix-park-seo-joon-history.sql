-- ═══════════════════════════════════════════════════════════════════
-- Park Seo Joon (박서준): give last year's history back to the grade-2 child
-- ═══════════════════════════════════════════════════════════════════
-- Two students share the name: one in Sunflower grade 1, one in Sunflower
-- grade 2. In February 2026 the app had one 박서준 record, the child then
-- in grade 1 (now grade 2), and his Fall 2025 report card and two old
-- readings were saved on it. At the March 2026 roster upload, the upload
-- matched by name and handed that record to the new first grader; the real
-- grade-2 child got a fresh record (created 2026-03-04). Since March each
-- teacher has picked the right child from their own class, so this school
-- year's data is on the right records. Only the older history is misplaced.
--
--   G1 record  22e70357-c9e0-42fb-9be1-d0c652a7c09e  (Sunflower grade 1)
--   G2 record  39e1e790-b722-4447-afba-804b23f6c90d  (Sunflower grade 2)
--
-- Moves from the G1 record to the G2 record:
--   • Fall 2025 (2025-2026) semester grades   (6 rows)
--   • Fall 2025 (2025-2026) report comment     (1 row)
--   • reading records dated before 2026-03-01  (2 rows: 2025-03-15, 2025-12-15)
-- Nothing else is touched. The roster upload that caused this is fixed in
-- src/lib/rosterMatch.ts.

-- Step 1 (read-only): exactly what will move. Should be 6 + 1 + 2 rows.
SELECT 'semester grade' AS kind, s.name AS what, sg.domain AS detail
FROM semester_grades sg JOIN semesters s ON s.id = sg.semester_id
WHERE sg.student_id = '22e70357-c9e0-42fb-9be1-d0c652a7c09e'
  AND s.name = 'Fall 2025' AND s.academic_year = '2025-2026'
UNION ALL
SELECT 'comment', s.name, left(c.text, 80)
FROM comments c JOIN semesters s ON s.id = c.semester_id
WHERE c.student_id = '22e70357-c9e0-42fb-9be1-d0c652a7c09e'
  AND s.name = 'Fall 2025' AND s.academic_year = '2025-2026'
UNION ALL
SELECT 'reading', r.date::text, concat(r.passage_title, ' · ', round(r.cwpm), ' CWPM')
FROM reading_assessments r
WHERE r.student_id = '22e70357-c9e0-42fb-9be1-d0c652a7c09e' AND r.date < '2026-03-01';

-- Step 1b (read-only): anything else on the G1 record from before the school
-- year began. Expect no rows; if some appear, they are likely the grade-2
-- child's too. Send them over before running step 2.
SELECT 'note' AS kind, created_at::date AS saved, left(note, 80) AS detail FROM student_notes
WHERE student_id = '22e70357-c9e0-42fb-9be1-d0c652a7c09e' AND created_at < '2026-03-01'
UNION ALL
SELECT 'goal', created_at::date, left(goal_text, 80) FROM student_goals
WHERE student_id = '22e70357-c9e0-42fb-9be1-d0c652a7c09e' AND created_at < '2026-03-01'
UNION ALL
SELECT 'class transfer', created_at::date, '' FROM class_transfers
WHERE student_id = '22e70357-c9e0-42fb-9be1-d0c652a7c09e' AND created_at < '2026-03-01';

-- Step 2: move them. All-or-nothing: if the counts are not exactly
-- 6 / 1 / 2, nothing changes and you get an error saying what was found.
DO $$
DECLARE
  g1 UUID := '22e70357-c9e0-42fb-9be1-d0c652a7c09e';
  g2 UUID := '39e1e790-b722-4447-afba-804b23f6c90d';
  fall25 UUID;
  n_sg INT; n_c INT; n_r INT;
BEGIN
  IF (SELECT COUNT(*) FROM students WHERE id IN (g1, g2) AND korean_name = '박서준' AND is_active) <> 2 THEN
    RAISE EXCEPTION 'The two 박서준 records are not as expected; nothing changed.';
  END IF;
  SELECT id INTO fall25 FROM semesters WHERE name = 'Fall 2025' AND academic_year = '2025-2026';
  IF fall25 IS NULL THEN RAISE EXCEPTION 'Fall 2025 semester not found; nothing changed.'; END IF;

  UPDATE semester_grades SET student_id = g2 WHERE student_id = g1 AND semester_id = fall25;
  GET DIAGNOSTICS n_sg = ROW_COUNT;
  UPDATE comments SET student_id = g2 WHERE student_id = g1 AND semester_id = fall25;
  GET DIAGNOSTICS n_c = ROW_COUNT;
  UPDATE reading_assessments SET student_id = g2 WHERE student_id = g1 AND date < '2026-03-01';
  GET DIAGNOSTICS n_r = ROW_COUNT;

  IF n_sg <> 6 OR n_c <> 1 OR n_r <> 2 THEN
    RAISE EXCEPTION 'Expected 6 semester grades, 1 comment, 2 readings; found % / % / %. Nothing changed.', n_sg, n_c, n_r;
  END IF;
  RAISE NOTICE 'Moved % semester grades, % comment, % readings to the grade-2 Park Seo Joon.', n_sg, n_c, n_r;
END $$;

-- Step 3: check. G1 should now start in Spring 2026; G2 should have Fall 2025.
SELECT CASE s.student_id WHEN '22e70357-c9e0-42fb-9be1-d0c652a7c09e' THEN 'G1 record' ELSE 'G2 record' END AS who,
       sem.name, sem.academic_year, COUNT(*) AS semester_grades
FROM semester_grades s JOIN semesters sem ON sem.id = s.semester_id
WHERE s.student_id IN ('22e70357-c9e0-42fb-9be1-d0c652a7c09e', '39e1e790-b722-4447-afba-804b23f6c90d')
GROUP BY 1, sem.name, sem.academic_year
ORDER BY 1, sem.academic_year, sem.name;

SELECT CASE student_id WHEN '22e70357-c9e0-42fb-9be1-d0c652a7c09e' THEN 'G1 record' ELSE 'G2 record' END AS who,
       date, passage_title, round(cwpm) AS cwpm
FROM reading_assessments
WHERE student_id IN ('22e70357-c9e0-42fb-9be1-d0c652a7c09e', '39e1e790-b722-4447-afba-804b23f6c90d')
ORDER BY 1, date;
