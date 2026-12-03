-- ============================================================================
-- Migrate any Van Sales Representative (VSR) Daily Attendance records in
-- public.visits to Outlet Trade Visits ('outlet').
-- Safe to run multiple times (idempotent).
-- ============================================================================

DO $$
DECLARE
  v_migrated_count integer := 0;
BEGIN
  WITH vsr_staff AS (
    SELECT s.id
    FROM public.staff s
    LEFT JOIN public.user_roles ur
      ON ur.id::text = s.assigned_role::text
      OR lower(ur.key) = lower(coalesce(s.assigned_role::text, ''))
    WHERE lower(coalesce(ur.key, s.assigned_role::text, '')) IN (
      'vsr',
      'van_sales_rep',
      'van_sales_representative'
    )
    OR lower(coalesce(ur.name, '')) LIKE '%van sales%'
    OR lower(coalesce(ur.name, '')) = 'vsr'
  ),
  updated_rows AS (
    UPDATE public.visits v
    SET visit_type = 'outlet'
    FROM vsr_staff t
    WHERE v.staff_id = t.id
      AND v.visit_type = 'attendance'
    RETURNING v.id
  )
  SELECT count(*) INTO v_migrated_count FROM updated_rows;

  RAISE NOTICE 'Migrated % VSR daily attendance record(s) to outlet trade visits.', v_migrated_count;
END $$;
