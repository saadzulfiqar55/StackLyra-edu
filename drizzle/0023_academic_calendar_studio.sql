-- StackLyra Edu: Academic Calendar Studio categories & strict internal-only enforcement
-- Adds PUBLIC_NOTICE, TEACHER_MEETING, and INTERNAL_EVENT categories and enforces
-- at the database level that internal teacher meetings & internal events can never be public.

ALTER TABLE public.academic_calendar_events
  DROP CONSTRAINT IF EXISTS academic_calendar_events_category_check;

ALTER TABLE public.academic_calendar_events
  ADD CONSTRAINT academic_calendar_events_category_check CHECK (
    category IN (
      'NATIONAL_HOLIDAY',
      'FESTIVAL',
      'VACATION',
      'SCHOOL_EVENT',
      'PTM',
      'EXAM_NOTE',
      'PUBLIC_NOTICE',
      'TEACHER_MEETING',
      'INTERNAL_EVENT'
    )
  );

UPDATE public.academic_calendar_events
SET is_public = false
WHERE category IN ('TEACHER_MEETING', 'INTERNAL_EVENT')
  AND is_public = true;

ALTER TABLE public.academic_calendar_events
  DROP CONSTRAINT IF EXISTS academic_calendar_events_internal_private_chk;

ALTER TABLE public.academic_calendar_events
  ADD CONSTRAINT academic_calendar_events_internal_private_chk CHECK (
    category NOT IN ('TEACHER_MEETING', 'INTERNAL_EVENT') OR is_public = false
  );
