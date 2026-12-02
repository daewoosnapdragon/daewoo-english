-- ═══════════════════════════════════════════════════════════════════
-- Students who share a name: are their records kept apart?
-- ═══════════════════════════════════════════════════════════════════
-- Read-only. Every grade, reading record, attendance mark, note etc. is tied
-- to a student's id, never to a name, so two students with one name (e.g.
-- 박서준 in Sunflower grade 1 and Sunflower grade 2) only get mixed if a
-- record was saved to the wrong id. The roster upload used to do that: it
-- matched file rows to students by Korean name with a grade either side,
-- so a new grade-1 박서준 could take over the grade-2 박서준's record.
-- Run each step in the Supabase SQL editor and read the results.

-- Step 1: every active student whose Korean or English name is shared.
SELECT s.id, s.korean_name, s.english_name, s.grade, s.english_class,
       s.korean_class, s.class_number, s.created_at, s.updated_at
FROM students s
WHERE s.is_active = true
  AND (
    s.korean_name IN (SELECT korean_name FROM students WHERE is_active = true GROUP BY korean_name HAVING COUNT(*) > 1)
    OR lower(s.english_name) IN (SELECT lower(english_name) FROM students WHERE is_active = true GROUP BY lower(english_name) HAVING COUNT(*) > 1)
  )
ORDER BY lower(s.english_name), s.grade;

-- Step 2: what is attached to each Park Seo Joon record.
-- A record whose history starts before its created_at, or whose reading or
-- phonics work looks like the other grade's, has the other child's data.
WITH p AS (
  SELECT id, english_name, korean_name, grade, english_class, created_at
  FROM students
  WHERE is_active = true
    AND (korean_name = '박서준' OR english_name ILIKE '%park%seo%joon%' OR english_name ILIKE '%park%seojoon%')
)
SELECT p.english_name, p.korean_name, p.grade, p.english_class, p.id, p.created_at::date AS record_created,
  (SELECT COUNT(*) FROM grades g WHERE g.student_id = p.id) AS grades,
  (SELECT COUNT(*) FROM semester_grades g WHERE g.student_id = p.id) AS semester_grades,
  (SELECT COUNT(*) FROM reading_assessments r WHERE r.student_id = p.id) AS reading,
  (SELECT MIN(r.date) FROM reading_assessments r WHERE r.student_id = p.id) AS first_reading,
  (SELECT COUNT(*) FROM phonics_checks c WHERE c.student_id = p.id) AS phonics,
  (SELECT COUNT(*) FROM attendance a WHERE a.student_id = p.id) AS attendance,
  (SELECT MIN(a.date) FROM attendance a WHERE a.student_id = p.id) AS first_attendance,
  (SELECT COUNT(*) FROM behavior_logs b WHERE b.student_id = p.id) AS behavior,
  (SELECT COUNT(*) FROM comments c WHERE c.student_id = p.id) AS comments,
  (SELECT COUNT(*) FROM student_wida_levels w WHERE w.student_id = p.id) AS wida,
  (SELECT COUNT(*) FROM level_test_scores l WHERE l.student_id = p.id) AS level_test
FROM p
ORDER BY p.grade;

-- Step 3: each Park Seo Joon record's dated history, oldest first, to see
-- where it switches from one child to the other. Replace the id.
-- SELECT 'reading' AS kind, date::text AS on_date, concat(passage_title, ' · ', round(cwpm), ' CWPM') AS detail FROM reading_assessments WHERE student_id = 'STUDENT_ID'
-- UNION ALL SELECT 'attendance', date::text, status FROM attendance WHERE student_id = 'STUDENT_ID'
-- UNION ALL SELECT 'behavior', date::text, left(note, 80) FROM behavior_logs WHERE student_id = 'STUDENT_ID'
-- ORDER BY on_date;
