-- ============================================================================
-- Migration: Staff Work Schedules Table, Staff Assignment Column & Strict RLS
-- - Creates public.work_schedules with day-of-week schedule definitions
-- - Adds work_schedule_id foreign key column to public.staff
-- - Seeds the standard schedules from the Pen Edge roster
-- - Enforces RLS: all authenticated users can read; ONLY HR, Admin, and NSM
--   can create, modify, delete schedules or assign schedules to staff.
-- Safe to run multiple times (idempotent).
-- ============================================================================

-- 1. Helper: true ONLY for active Administrator, HR, or National Sales Manager (NSM)
CREATE OR REPLACE FUNCTION public.is_hr_admin_or_nsm()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.staff s
    LEFT JOIN public.user_roles ur
      ON ur.id::text = s.assigned_role::text
      OR lower(ur.key) = lower(COALESCE(s.assigned_role::text, ''))
    WHERE auth.uid() IS NOT NULL
      AND (
        s.auth_user_id = auth.uid()
        OR lower(s.email) = lower(auth.jwt()->>'email')
        OR lower(s.email) = lower((SELECT email FROM auth.users WHERE id = auth.uid()))
      )
      AND COALESCE(s.is_active, true) = true
      AND (
        lower(COALESCE(ur.key, s.assigned_role::text, '')) IN (
          'administrator',
          'admin',
          'hr',
          'human_resources',
          'national_sales_manager',
          'nsm'
        )
        OR lower(COALESCE(ur.name, '')) LIKE '%admin%'
        OR lower(COALESCE(ur.name, '')) LIKE '%human resource%'
        OR lower(COALESCE(ur.name, '')) LIKE '%national sales manager%'
        OR s.role IN (1, 2)
        OR s.assigned_role::text IN (
          'a0000000-0000-4000-8000-000000000001',
          'a0000000-0000-4000-8000-000000000002',
          'a0000000-0000-4000-8000-000000000003',
          '21d906a9-2842-4f97-a7ca-7345ee70432a'
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.is_hr_admin_or_nsm() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_hr_admin_or_nsm() TO authenticated;

-- 2. Create public.work_schedules table
-- working_days uses JS/ISO-friendly day indices: 0=Sun, 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat
CREATE TABLE IF NOT EXISTS public.work_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  description text,
  channel text DEFAULT 'All',
  working_days integer[] NOT NULL CHECK (cardinality(working_days) BETWEEN 1 AND 7),
  days_per_week integer NOT NULL CHECK (days_per_week BETWEEN 1 AND 7),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Add work_schedule_id column to public.staff
ALTER TABLE public.staff
  ADD COLUMN IF NOT EXISTS work_schedule_id uuid REFERENCES public.work_schedules(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_staff_work_schedule_id ON public.staff(work_schedule_id);

-- 4. Enable & enforce strict RLS on public.work_schedules
ALTER TABLE public.work_schedules ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.work_schedules FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.work_schedules TO authenticated;

DROP POLICY IF EXISTS "work_schedules_select_authenticated" ON public.work_schedules;
CREATE POLICY "work_schedules_select_authenticated"
  ON public.work_schedules FOR SELECT
  TO authenticated
  USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "work_schedules_insert_hr_admin_nsm" ON public.work_schedules;
CREATE POLICY "work_schedules_insert_hr_admin_nsm"
  ON public.work_schedules FOR INSERT
  TO authenticated
  WITH CHECK (public.is_hr_admin_or_nsm());

DROP POLICY IF EXISTS "work_schedules_update_hr_admin_nsm" ON public.work_schedules;
CREATE POLICY "work_schedules_update_hr_admin_nsm"
  ON public.work_schedules FOR UPDATE
  TO authenticated
  USING (public.is_hr_admin_or_nsm())
  WITH CHECK (public.is_hr_admin_or_nsm());

DROP POLICY IF EXISTS "work_schedules_delete_hr_admin_nsm" ON public.work_schedules;
CREATE POLICY "work_schedules_delete_hr_admin_nsm"
  ON public.work_schedules FOR DELETE
  TO authenticated
  USING (public.is_hr_admin_or_nsm());

-- 5. SECURITY DEFINER RPC for HR / Admin / NSM to assign a work schedule to any staff profile
CREATE OR REPLACE FUNCTION public.assign_staff_work_schedule(
  p_staff_id uuid,
  p_work_schedule_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_hr_admin_or_nsm() THEN
    RETURN jsonb_build_object(
      'success', false,
      'message', 'Unauthorized: Only HR, Administrators, or National Sales Managers can assign work schedules.'
    );
  END IF;

  IF p_work_schedule_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.work_schedules WHERE id = p_work_schedule_id
  ) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Selected work schedule does not exist.');
  END IF;

  UPDATE public.staff
  SET work_schedule_id = p_work_schedule_id
  WHERE id = p_staff_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Staff profile not found.');
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'staff_id', p_staff_id,
    'work_schedule_id', p_work_schedule_id,
    'message', 'Work schedule updated successfully.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.assign_staff_work_schedule(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_staff_work_schedule(uuid, uuid) TO authenticated;

-- 6. Seed standard Pen Edge work schedules (idempotent)
INSERT INTO public.work_schedules (name, description, channel, working_days, days_per_week, is_active)
VALUES
  (
    'Fridays, Saturdays & Sundays',
    'Weekend On-Trade activation schedule (3 days per week).',
    'ONT',
    ARRAY[5, 6, 0],
    3,
    true
  ),
  (
    'Wednesdays, Fridays, Saturdays & Sundays',
    'Extended On-Trade schedule including mid-week Wednesday activation (4 days per week).',
    'ONT',
    ARRAY[3, 5, 6, 0],
    4,
    true
  ),
  (
    'Tuesdays to Saturdays',
    'Key Account 5-day operational schedule (Tuesday through Saturday).',
    'KA',
    ARRAY[2, 3, 4, 5, 6],
    5,
    true
  ),
  (
    'Tuesdays to Sundays',
    'Key Account 6-day operational schedule (Tuesday through Sunday).',
    'KA',
    ARRAY[2, 3, 4, 5, 6, 0],
    6,
    true
  ),
  (
    'Mondays to Saturdays',
    'Standard 6-day field sales & management schedule (Monday through Saturday).',
    'All',
    ARRAY[1, 2, 3, 4, 5, 6],
    6,
    true
  ),
  (
    'Daily (Mondays to Sundays)',
    'Full 7-day weekly coverage schedule.',
    'All',
    ARRAY[0, 1, 2, 3, 4, 5, 6],
    7,
    true
  )
ON CONFLICT (name) DO NOTHING;

-- 7. Auto-assign initial schedules for the named staff from the roster (only where currently NULL)
DO $$
DECLARE
  v_sched_3d uuid;
  v_sched_4d uuid;
  v_sched_5d uuid;
  v_sched_6d uuid;
BEGIN
  SELECT id INTO v_sched_3d FROM public.work_schedules WHERE name = 'Fridays, Saturdays & Sundays' LIMIT 1;
  SELECT id INTO v_sched_4d FROM public.work_schedules WHERE name = 'Wednesdays, Fridays, Saturdays & Sundays' LIMIT 1;
  SELECT id INTO v_sched_5d FROM public.work_schedules WHERE name = 'Tuesdays to Saturdays' LIMIT 1;
  SELECT id INTO v_sched_6d FROM public.work_schedules WHERE name = 'Tuesdays to Sundays' LIMIT 1;

  IF v_sched_3d IS NOT NULL THEN
    UPDATE public.staff
    SET work_schedule_id = v_sched_3d
    WHERE work_schedule_id IS NULL
      AND lower(trim(name)) IN (
        'okechukwu amara maryrose',
        'egwu cynthia mmasinachi',
        'amara jacinta ekwunife',
        'inya faith sochima',
        'kalani uzoamaka',
        'marcel miriam',
        'confidence ada nwaozuzu',
        'begold inate trust',
        'stacy b samuel',
        'zinabari gentle'
      );
  END IF;

  IF v_sched_4d IS NOT NULL THEN
    UPDATE public.staff
    SET work_schedule_id = v_sched_4d
    WHERE work_schedule_id IS NULL
      AND lower(trim(name)) IN (
        'happiness kayode',
        'happiness alabi'
      );
  END IF;

  IF v_sched_5d IS NOT NULL THEN
    UPDATE public.staff
    SET work_schedule_id = v_sched_5d
    WHERE work_schedule_id IS NULL
      AND lower(trim(name)) IN (
        'glory basil',
        'elizabeth otonye ibibama',
        'jato ayibaemomoemi'
      );
  END IF;

  IF v_sched_6d IS NOT NULL THEN
    UPDATE public.staff
    SET work_schedule_id = v_sched_6d
    WHERE work_schedule_id IS NULL
      AND lower(trim(name)) IN (
        'obot patience ofonime',
        'esther peterson isaac',
        'joy demere iwolo',
        'dorathy ekong',
        'urang esuikup anthony',
        'oluchi nnamdi',
        'blessing francis',
        'adewunmi wasilat afolashade',
        'eniola mistura',
        'sumi awolowo',
        'chinansa mbah',
        'chiamaka favour',
        'gbemi oynkan',
        'caroline oyegoke'
      );
  END IF;
END $$;
