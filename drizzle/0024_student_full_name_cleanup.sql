-- Allow students to be stored with a single full name in `first_name`
-- (empty `last_name`) instead of forcing Pakistani student names to be split
-- or padded with father/guardian names.

ALTER TABLE students
  ALTER COLUMN last_name SET DEFAULT '';

-- Clean up existing student rows where `last_name` was populated with the
-- linked father/guardian's full name (exact case-insensitive match) or a
-- placeholder dash ('-'), while preserving genuine student surnames that
-- differ from the guardian's full name.
UPDATE students s
SET
  last_name = '',
  updated_at = now()
WHERE trim(s.last_name) = '-'
   OR (
     trim(s.last_name) <> ''
     AND EXISTS (
       SELECT 1
       FROM student_guardians sg
       JOIN guardians g ON g.id = sg.guardian_id
       WHERE sg.student_id = s.id
         AND lower(trim(s.last_name)) = lower(trim(g.full_name))
     )
   );
