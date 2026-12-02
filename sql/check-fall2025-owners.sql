-- ═══════════════════════════════════════════════════════════════════
-- Same-named students: whose Fall 2025 report card is on which record?
-- ═══════════════════════════════════════════════════════════════════
-- Read-only. Run this one query on its own (the SQL editor shows only the
-- last result). For every active student who shares a name, it shows the
-- Fall 2025 semester grades on their record and which child's scores those
-- are, by comparing them with the Fall 2025 grade-average file
-- (supabase/migration-fall2025-grades-part1/2.sql). "(5/5)" means all five
-- domains match that child exactly. A record matching the other same-named
-- child holds that child's report card; a record with no Fall 2025 when the
-- file lists that child lost theirs.

WITH fp(label, domain, val) AS (VALUES
    ('Kim Na Eun (Selena) (G2)','reading',87.0),
    ('Kim Na Eun (Selena) (G2)','phonics',85.8),
    ('Kim Na Eun (Selena) (G2)','writing',82.9),
    ('Kim Na Eun (Selena) (G2)','speaking',96.9),
    ('Kim Na Eun (Selena) (G2)','language',82.5),
    ('Kim Ha Jin (Leo) (G2) [not Snapdragon in 2025]','reading',95.0),
    ('Kim Ha Jin (Leo) (G2) [not Snapdragon in 2025]','phonics',93.1),
    ('Kim Ha Jin (Leo) (G2) [not Snapdragon in 2025]','writing',89.2),
    ('Kim Ha Jin (Leo) (G2) [not Snapdragon in 2025]','speaking',97.2),
    ('Kim Ha Jin (Leo) (G2) [not Snapdragon in 2025]','language',99.2),
    ('Lee Jian (G2)','reading',50.0),
    ('Lee Jian (G2)','phonics',64.4),
    ('Lee Jian (G2)','writing',56.6),
    ('Lee Jian (G2)','speaking',68.1),
    ('Lee Jian (G2)','language',51.2),
    ('Park Seo Joon (G2)','reading',85.6),
    ('Park Seo Joon (G2)','phonics',80.4),
    ('Park Seo Joon (G2)','writing',85.2),
    ('Park Seo Joon (G2)','speaking',82.8),
    ('Park Seo Joon (G2)','language',87.7),
    ('Kim Ha Jin (Leo) (G2) [Snapdragon in 2025]','reading',70.9),
    ('Kim Ha Jin (Leo) (G2) [Snapdragon in 2025]','phonics',69.2),
    ('Kim Ha Jin (Leo) (G2) [Snapdragon in 2025]','writing',70.6),
    ('Kim Ha Jin (Leo) (G2) [Snapdragon in 2025]','speaking',75.8),
    ('Kim Ha Jin (Leo) (G2) [Snapdragon in 2025]','language',78.7),
    ('Lee Hyun Jun (G2)','reading',67.9),
    ('Lee Hyun Jun (G2)','phonics',79.3),
    ('Lee Hyun Jun (G2)','writing',58.0),
    ('Lee Hyun Jun (G2)','speaking',80.2),
    ('Lee Hyun Jun (G2)','language',76.5),
    ('Lee Ji Ahn (G2)','reading',29.5),
    ('Lee Ji Ahn (G2)','phonics',82.4),
    ('Lee Ji Ahn (G2)','writing',52.1),
    ('Lee Ji Ahn (G2)','speaking',78.1),
    ('Lee Ji Ahn (G2)','language',80.5),
    ('Lee Ji Ahn (G3)','reading',68.0),
    ('Lee Ji Ahn (G3)','phonics',72.0),
    ('Lee Ji Ahn (G3)','writing',86.0),
    ('Lee Ji Ahn (G3)','speaking',89.2),
    ('Lee Ji Ahn (G3)','language',83.9),
    ('Seo Ji Ahn (G3)','reading',72.6),
    ('Seo Ji Ahn (G3)','phonics',71.2),
    ('Seo Ji Ahn (G3)','writing',88.5),
    ('Seo Ji Ahn (G3)','speaking',94.0),
    ('Seo Ji Ahn (G3)','language',82.1),
    ('Kim Ji Woo (G3)','reading',95.8),
    ('Kim Ji Woo (G3)','phonics',96.5),
    ('Kim Ji Woo (G3)','writing',95.8),
    ('Kim Ji Woo (G3)','speaking',96.7),
    ('Kim Ji Woo (G3)','language',97.0),
    ('Kim Jiwoo (G3)','reading',81.7),
    ('Kim Jiwoo (G3)','phonics',63.8),
    ('Kim Jiwoo (G3)','writing',67.6),
    ('Kim Jiwoo (G3)','speaking',86.8),
    ('Kim Jiwoo (G3)','language',93.0),
    ('Kim Woo Bin (G3)','reading',72.2),
    ('Kim Woo Bin (G3)','phonics',74.5),
    ('Kim Woo Bin (G3)','writing',69.4),
    ('Kim Woo Bin (G3)','speaking',73.2),
    ('Kim Woo Bin (G3)','language',69.2),
    ('Kim Woo Bin (Bin) (G3)','reading',86.2),
    ('Kim Woo Bin (Bin) (G3)','phonics',88.9),
    ('Kim Woo Bin (Bin) (G3)','writing',86.2),
    ('Kim Woo Bin (Bin) (G3)','speaking',89.1),
    ('Kim Woo Bin (Bin) (G3)','language',86.9),
    ('Park Seo Eun (Lisa) (G3)','reading',97.8),
    ('Park Seo Eun (Lisa) (G3)','phonics',96.0),
    ('Park Seo Eun (Lisa) (G3)','writing',96.5),
    ('Park Seo Eun (Lisa) (G3)','speaking',93.0),
    ('Park Seo Eun (Lisa) (G3)','language',93.0),
    ('Lee Seung Ha (G3)','reading',85.0),
    ('Lee Seung Ha (G3)','phonics',91.3),
    ('Lee Seung Ha (G3)','writing',82.2),
    ('Lee Seung Ha (G3)','speaking',89.2),
    ('Lee Seung Ha (G3)','language',90.0),
    ('Kim Na Eun (G3)','reading',81.0),
    ('Kim Na Eun (G3)','phonics',86.1),
    ('Kim Na Eun (G3)','writing',83.5),
    ('Kim Na Eun (G3)','speaking',92.2),
    ('Kim Na Eun (G3)','language',77.8),
    ('Park Rah On (Leon) (G3)','reading',52.0),
    ('Park Rah On (Leon) (G3)','phonics',66.7),
    ('Park Rah On (Leon) (G3)','writing',74.7),
    ('Park Rah On (Leon) (G3)','speaking',73.2),
    ('Park Rah On (Leon) (G3)','language',53.0),
    ('Park Seo Eun (G4)','reading',90.8),
    ('Park Seo Eun (G4)','phonics',83.7),
    ('Park Seo Eun (G4)','writing',81.5),
    ('Park Seo Eun (G4)','speaking',93.3),
    ('Park Seo Eun (G4)','language',93.3),
    ('Kim Ah hyeon (G4)','reading',87.1),
    ('Kim Ah hyeon (G4)','phonics',73.8),
    ('Kim Ah hyeon (G4)','writing',82.6),
    ('Kim Ah hyeon (G4)','speaking',91.5),
    ('Kim Ah hyeon (G4)','language',86.9),
    ('Lee Hyun Jun (G4)','reading',77.0),
    ('Lee Hyun Jun (G4)','phonics',78.1),
    ('Lee Hyun Jun (G4)','writing',75.4),
    ('Lee Hyun Jun (G4)','speaking',77.5),
    ('Lee Hyun Jun (G4)','language',72.6),
    ('Lee Seung Ha (Evan) (G5)','reading',83.3),
    ('Lee Seung Ha (Evan) (G5)','phonics',80.5),
    ('Lee Seung Ha (Evan) (G5)','writing',77.1),
    ('Lee Seung Ha (Evan) (G5)','speaking',95.5),
    ('Lee Seung Ha (Evan) (G5)','language',83.4),
    ('Park Ra On (G5)','reading',76.8),
    ('Park Ra On (G5)','phonics',91.5),
    ('Park Ra On (G5)','writing',92.7),
    ('Park Ra On (G5)','speaking',100.0),
    ('Park Ra On (G5)','language',93.5),
    ('Kim Ah hyun (G5)','reading',64.0),
    ('Kim Ah hyun (G5)','phonics',85.3),
    ('Kim Ah hyun (G5)','writing',72.8),
    ('Kim Ah hyun (G5)','speaking',94.5),
    ('Kim Ah hyun (G5)','language',84.9),
    ('Kim Na Yoon (Chloe) (G5)','reading',84.2),
    ('Kim Na Yoon (Chloe) (G5)','phonics',81.2),
    ('Kim Na Yoon (Chloe) (G5)','writing',77.5),
    ('Kim Na Yoon (Chloe) (G5)','speaking',85.8),
    ('Kim Na Yoon (Chloe) (G5)','language',76.2),
    ('Lee Jun Seo (Jun) (G5)','reading',90.9),
    ('Lee Jun Seo (Jun) (G5)','phonics',89.5),
    ('Lee Jun Seo (Jun) (G5)','writing',86.4),
    ('Lee Jun Seo (Jun) (G5)','speaking',91.4),
    ('Lee Jun Seo (Jun) (G5)','language',85.9),
    ('Yoon Seo Eun (G5)','reading',97.0),
    ('Yoon Seo Eun (G5)','phonics',96.2),
    ('Yoon Seo Eun (G5)','writing',96.0),
    ('Yoon Seo Eun (G5)','speaking',94.8),
    ('Yoon Seo Eun (G5)','language',96.0),
    ('Yoon Seo Eun (Sunny) (G5)','reading',86.8),
    ('Yoon Seo Eun (Sunny) (G5)','phonics',97.5),
    ('Yoon Seo Eun (Sunny) (G5)','writing',97.5),
    ('Yoon Seo Eun (Sunny) (G5)','speaking',95.0),
    ('Yoon Seo Eun (Sunny) (G5)','language',99.0)
),
dup AS (
  SELECT s.* FROM students s
  WHERE s.is_active = true
    AND (
      s.korean_name IN (SELECT korean_name FROM students WHERE is_active = true GROUP BY korean_name HAVING COUNT(*) > 1)
      OR lower(s.english_name) IN (SELECT lower(english_name) FROM students WHERE is_active = true GROUP BY lower(english_name) HAVING COUNT(*) > 1)
    )
),
mine AS (
  -- A grade can sit in either column: calculated_grade (worked out) or final_grade (typed in or imported).
  SELECT d.id, sg.domain, COALESCE(sg.final_grade, sg.calculated_grade) AS score
  FROM dup d
  JOIN semester_grades sg ON sg.student_id = d.id
  JOIN semesters s ON s.id = sg.semester_id
  WHERE s.name = 'Fall 2025' AND s.academic_year = '2025-2026' AND sg.domain <> 'overall'
)
SELECT d.english_name, d.korean_name, d.grade, d.english_class, d.id,
  (SELECT string_agg(m.domain || ' ' || COALESCE(m.score::text, 'blank'), ', ' ORDER BY m.domain) FROM mine m WHERE m.id = d.id) AS fall_2025_on_record,
  (SELECT string_agg(x.label || ' (' || x.n || '/5)', '; ')
     FROM (SELECT fp.label, COUNT(*) AS n
           FROM mine m JOIN fp ON fp.domain = m.domain AND abs(fp.val - m.score) < 0.051
           WHERE m.id = d.id GROUP BY fp.label HAVING COUNT(*) >= 3) x) AS scores_belong_to
FROM dup d
ORDER BY lower(d.korean_name), d.grade, d.english_name;
