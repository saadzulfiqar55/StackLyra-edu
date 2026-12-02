-- Migration 0010: Tenant Custom Branding (School Name & Logo override)
-- Adds white-label display options to the RLS-protected school_preferences table.

ALTER TABLE school_preferences
  ADD COLUMN IF NOT EXISTS use_custom_branding boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS brand_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS brand_logo_url text NOT NULL DEFAULT '';

-- Enforce safe length and strict raster-only data URI format (blocks SVG/XSS payloads).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'school_preferences_brand_name_len_chk'
  ) THEN
    ALTER TABLE school_preferences
      ADD CONSTRAINT school_preferences_brand_name_len_chk
      CHECK (length(brand_name) <= 100);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'school_preferences_brand_logo_chk'
  ) THEN
    ALTER TABLE school_preferences
      ADD CONSTRAINT school_preferences_brand_logo_chk
      CHECK (
        brand_logo_url = ''
        OR (
          length(brand_logo_url) <= 300000
          AND brand_logo_url ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'
        )
      );
  END IF;
END $$;
