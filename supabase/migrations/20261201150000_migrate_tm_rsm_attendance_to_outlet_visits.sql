-- ============================================================================
-- Migrate any Trade Manager (TM) and Regional Sales Manager (RSM) Daily
-- Attendance records in public.visits to Outlet Trade Visits ('outlet').
-- Safe to run multiple times (idempotent).
-- ============================================================================

DO $$
DECLARE
  v_migrated_count integer := 0;
BEGIN
  WITH tm_rsm_staff AS (
    SELECT s.id
    FROM public.staff s
    LEFT JOIN public.user_roles ur
      ON ur.id::text = s.assigned_role::text
      OR lower(ur.key) = lower(coalesce(s.assigned_role::text, ''))
    WHERE lower(coalesce(ur.key, s.assigned_role::text, '')) IN (
      'sales_executive',
      'tm',
      'trade_manager',
      'regional_sales_manager',
      'rsm'
    )
    OR lower(coalesce(ur.name, '')) LIKE '%trade manager%'
    OR lower(coalesce(ur.name, '')) LIKE '%sales executive%'
    OR lower(coalesce(ur.name, '')) LIKE '%regional sales manager%'
  ),
  updated_rows AS (
    UPDATE public.visits v
    SET visit_type = 'outlet'
    FROM tm_rsm_staff t
    WHERE v.staff_id = t.id
      AND v.visit_type = 'attendance'
    RETURNING v.id
  )
  SELECT count(*) INTO v_migrated_count FROM updated_rows;

  RAISE NOTICE 'Migrated % TM/RSM daily attendance record(s) to outlet trade visits.', v_migrated_count;
END $$;
