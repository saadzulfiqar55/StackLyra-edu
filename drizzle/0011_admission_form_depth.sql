-- Migration 0011: Rich Online Admission Form fields on admission_inquiries
-- Stores B-Form/CNIC, preferred section & study group, student photo (raster data URI),
-- emergency contact, guardian occupation, and province/city.

ALTER TABLE admission_inquiries
  ADD COLUMN IF NOT EXISTS b_form_no text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS section_id uuid REFERENCES sections(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS study_group_id uuid REFERENCES study_groups(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS photo_url text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS alternate_phone text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS guardian_occupation text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS province text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS city text NOT NULL DEFAULT '';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'admission_inquiries_photo_chk'
  ) THEN
    ALTER TABLE admission_inquiries
      ADD CONSTRAINT admission_inquiries_photo_chk
      CHECK (
        photo_url = ''
        OR (
          length(photo_url) <= 180000
          AND photo_url ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'
        )
      );
  END IF;
END $$;
