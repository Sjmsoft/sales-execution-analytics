-- ============================================================================
-- Migration: Organization-Wide Geofence Policy Settings (Supabase-Backed)
-- - Creates singleton public.geofence_settings table (id = 'default')
-- - Allows all authenticated staff to READ live geofence policy on Check-In
-- - Restricts INSERT / UPDATE strictly to active Administrators via RLS
-- - Never stores server-side secret keys in browser-accessible columns
-- Safe to run multiple times (idempotent).
-- ============================================================================

-- 1. Helper: true ONLY for active Administrator accounts
CREATE OR REPLACE FUNCTION public.is_strict_admin_user()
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
        lower(COALESCE(ur.key, s.assigned_role::text, '')) IN ('administrator', 'admin')
        OR lower(COALESCE(ur.name, '')) LIKE '%admin%'
        OR s.role = 1
        OR s.assigned_role::text IN (
          'a0000000-0000-4000-8000-000000000001',
          '21d906a9-2842-4f97-a7ca-7345ee70432a'
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.is_strict_admin_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_strict_admin_user() TO authenticated;

-- 2. Singleton table storing the organization's live geofence policy
CREATE TABLE IF NOT EXISTS public.geofence_settings (
  id text PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  provider text NOT NULL DEFAULT 'native' CHECK (provider IN ('radar', 'google_maps', 'mapbox', 'native')),
  enabled boolean NOT NULL DEFAULT true,
  environment text NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'test')),
  default_radius_meters integer NOT NULL DEFAULT 175 CHECK (default_radius_meters BETWEEN 20 AND 5000),
  enforcement_mode text NOT NULL DEFAULT 'strict' CHECK (enforcement_mode IN ('strict', 'warning', 'audit')),
  require_mock_location_check boolean NOT NULL DEFAULT true,
  max_allowable_accuracy_meters integer NOT NULL DEFAULT 120 CHECK (max_allowable_accuracy_meters BETWEEN 20 AND 500),
  auto_sync_outlets boolean NOT NULL DEFAULT true,
  publishable_api_key text NOT NULL DEFAULT '',
  updated_by uuid REFERENCES public.staff(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Seed singleton default row
INSERT INTO public.geofence_settings (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

-- 3. Strict Row-Level Security
ALTER TABLE public.geofence_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.geofence_settings FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.geofence_settings TO authenticated;

DROP POLICY IF EXISTS "geofence_settings_select_authenticated" ON public.geofence_settings;
CREATE POLICY "geofence_settings_select_authenticated"
  ON public.geofence_settings FOR SELECT
  TO authenticated
  USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "geofence_settings_insert_admin_only" ON public.geofence_settings;
CREATE POLICY "geofence_settings_insert_admin_only"
  ON public.geofence_settings FOR INSERT
  TO authenticated
  WITH CHECK (public.is_strict_admin_user());

DROP POLICY IF EXISTS "geofence_settings_update_admin_only" ON public.geofence_settings;
CREATE POLICY "geofence_settings_update_admin_only"
  ON public.geofence_settings FOR UPDATE
  TO authenticated
  USING (public.is_strict_admin_user())
  WITH CHECK (public.is_strict_admin_user());
