-- =============================================================================
-- Pen Edge Limited — Fix Staff Update RLS & Admin-Strict User Management Policy
-- Migration: 20261130123500_fix_staff_update_rls_strict_admin.sql
-- =============================================================================

-- 1. Ensure all existing staff rows have auth_user_id linked to auth.users by email
UPDATE public.staff s
SET auth_user_id = u.id
FROM auth.users u
WHERE lower(s.email) = lower(u.email)
  AND (s.auth_user_id IS NULL OR s.auth_user_id <> u.id);

-- 2. Recreate Staff RLS policies using public.is_strict_admin() so Administrators
--    can reliably insert, update, and delete any staff record without PGRST203/RLS ambiguity.
ALTER TABLE public.staff ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Administrators can insert staff" ON public.staff;
CREATE POLICY "Administrators can insert staff"
  ON public.staff
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_strict_admin()
    OR NOT EXISTS (SELECT 1 FROM public.staff)
  );

DROP POLICY IF EXISTS "Administrators can update staff" ON public.staff;
CREATE POLICY "Administrators can update staff"
  ON public.staff
  FOR UPDATE
  TO authenticated
  USING (
    public.is_strict_admin()
    OR auth_user_id = auth.uid()
    OR lower(email) = lower(COALESCE(auth.jwt()->>'email', ''))
  )
  WITH CHECK (
    public.is_strict_admin()
    OR auth_user_id = auth.uid()
    OR lower(email) = lower(COALESCE(auth.jwt()->>'email', ''))
  );

DROP POLICY IF EXISTS "Administrators can delete staff" ON public.staff;
CREATE POLICY "Administrators can delete staff"
  ON public.staff
  FOR DELETE
  TO authenticated
  USING (public.is_strict_admin());

-- 3. Also provide a SECURITY DEFINER RPC for Administrators to update any staff record cleanly
CREATE OR REPLACE FUNCTION public.admin_update_staff_account(
  p_id uuid,
  p_name text,
  p_email text,
  p_phone text DEFAULT NULL,
  p_region text DEFAULT NULL,
  p_team text DEFAULT NULL,
  p_is_active boolean DEFAULT true,
  p_assigned_role uuid DEFAULT NULL,
  p_role integer DEFAULT 5,
  p_reports_to uuid DEFAULT NULL,
  p_assigned_regions text[] DEFAULT '{}',
  p_avatar_url text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated public.staff%ROWTYPE;
BEGIN
  IF NOT public.is_strict_admin() THEN
    RAISE EXCEPTION 'Only System Administrators can update staff accounts.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.staff
  SET
    name = p_name,
    email = p_email,
    phone = p_phone,
    region = p_region,
    team = p_team,
    is_active = COALESCE(p_is_active, true),
    assigned_role = COALESCE(p_assigned_role, assigned_role),
    role = COALESCE(p_role, role),
    reports_to = p_reports_to,
    assigned_regions = COALESCE(p_assigned_regions, '{}'),
    avatar_url = p_avatar_url
  WHERE id = p_id
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Staff record not found');
  END IF;

  RETURN jsonb_build_object('success', true, 'id', v_updated.id);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_staff_account(uuid, text, text, text, text, text, boolean, uuid, integer, uuid, text[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_staff_account(uuid, text, text, text, text, text, boolean, uuid, integer, uuid, text[], text) TO authenticated;
