-- Who added a book. Set for books teachers add from Class plans; publisher books stay null.
ALTER TABLE curriculum_books ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES teachers(id) ON DELETE SET NULL;
