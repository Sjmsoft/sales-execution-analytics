-- ============================================================================
-- Clean Excel-corrupted scientific-notation phone numbers in public.outlets
-- (e.g. "2.34814E+12" where Excel truncated trailing digits during CSV import).
-- Safe to run multiple times (idempotent).
-- ============================================================================

DO $$
DECLARE
  v_cleaned_count integer := 0;
BEGIN
  WITH updated_rows AS (
    UPDATE public.outlets
    SET contact_person_phone = NULL
    WHERE contact_person_phone IS NOT NULL
      AND contact_person_phone ~ '^[+-]?[0-9]+(\.[0-9]+)?[eE][+-]?[0-9]+$'
    RETURNING id
  )
  SELECT count(*) INTO v_cleaned_count FROM updated_rows;

  RAISE NOTICE 'Cleared % Excel-truncated scientific notation phone value(s) in public.outlets.', v_cleaned_count;
END $$;
