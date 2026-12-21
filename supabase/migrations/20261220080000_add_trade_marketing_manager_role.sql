-- ============================================================================
-- Migration: Add Trade Marketing Manager (TMM) Role & Outlet Field Photos
-- 1. Inserts the "Trade Marketing Manager" (trade_marketing_manager) system role.
-- 2. Updates is_management_role() helper to include TMM.
-- 3. Adds WhatsApp group configuration columns to public.company_settings.
-- 4. Creates public.outlet_field_photos table for outlet photos & comments
--    with WhatsApp sharing tracking and RLS policies.
-- Safe to run multiple times (idempotent).
-- ============================================================================

-- 1. Insert Trade Marketing Manager role into public.user_roles
INSERT INTO public.user_roles (
  id,
  key,
  name,
  hierarchy_level,
  sort_order,
  can_manage_staff,
  can_assign_targets,
  can_view_all_sales,
  description
)
VALUES (
  'a0000000-0000-4000-8000-000000000008',
  'trade_marketing_manager',
  'Trade Marketing Manager',
  2,
  4,
  false,
  false,
  true,
  'Accesses all outlets/regions, checks in, shares outlet photos to WhatsApp, monitors all BAs.'
)
ON CONFLICT (key) DO UPDATE SET
  name = EXCLUDED.name,
  hierarchy_level = EXCLUDED.hierarchy_level,
  sort_order = EXCLUDED.sort_order,
  can_view_all_sales = EXCLUDED.can_view_all_sales,
  description = EXCLUDED.description;

-- 2. Update is_management_role() to recognize trade_marketing_manager / tmm
CREATE OR REPLACE FUNCTION public.is_management_role()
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
        COALESCE(ur.can_assign_targets, false) = true
        OR COALESCE(ur.can_manage_staff, false) = true
        OR lower(COALESCE(ur.key, s.assigned_role::text, '')) IN (
          'administrator',
          'admin',
          'national_sales_manager',
          'nsm',
          'trade_marketing_manager',
          'tmm',
          'regional_sales_manager',
          'rsm',
          'sales_executive',
          'tm',
          'trade_manager',
          'hr',
          'human_resources'
        )
        OR s.role IN (1, 2, 3, 4, 8)
      )
  );
$$;

REVOKE ALL ON FUNCTION public.is_management_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_management_role() TO authenticated;

-- 3. Add optional WhatsApp group fields to public.company_settings
DO $$
BEGIN
  IF to_regclass('public.company_settings') IS NOT NULL THEN
    ALTER TABLE public.company_settings
      ADD COLUMN IF NOT EXISTS whatsapp_group_name text,
      ADD COLUMN IF NOT EXISTS whatsapp_group_url text;
  END IF;
END $$;

-- 4. Create public.outlet_field_photos for TMM / Manager outlet photos & comments
CREATE TABLE IF NOT EXISTS public.outlet_field_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  outlet_id text,
  outlet_name text NOT NULL,
  region text,
  staff_id text,
  staff_name text NOT NULL,
  staff_role text,
  photo_url text NOT NULL,
  comment text,
  visit_id text,
  shared_to_whatsapp_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_outlet_field_photos_created_at
  ON public.outlet_field_photos (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_outlet_field_photos_outlet_id
  ON public.outlet_field_photos (outlet_id);

ALTER TABLE public.outlet_field_photos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "outlet_field_photos_select_authenticated" ON public.outlet_field_photos;
CREATE POLICY "outlet_field_photos_select_authenticated"
  ON public.outlet_field_photos FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "outlet_field_photos_insert_authenticated" ON public.outlet_field_photos;
CREATE POLICY "outlet_field_photos_insert_authenticated"
  ON public.outlet_field_photos FOR INSERT
  TO authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "outlet_field_photos_update_authenticated" ON public.outlet_field_photos;
CREATE POLICY "outlet_field_photos_update_authenticated"
  ON public.outlet_field_photos FOR UPDATE
  TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "outlet_field_photos_delete_authenticated" ON public.outlet_field_photos;
CREATE POLICY "outlet_field_photos_delete_authenticated"
  ON public.outlet_field_photos FOR DELETE
  TO authenticated
  USING (
    public.is_strict_admin()
    OR public.is_management_role()
  );
