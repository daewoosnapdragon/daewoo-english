-- ═══════════════════════════════════════════════════════════════════
-- Kim Eun Jong: one child, one record
-- ═══════════════════════════════════════════════════════════════════
-- Kim Eun Jong (김은종, grade 3)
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
