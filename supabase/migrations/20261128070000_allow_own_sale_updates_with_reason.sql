-- =============================================================================
-- Pen Edge Limited — Sales Update Policy: Record Owner (Own Sales) + Strict Admin (All Sales)
-- Migration: 20261128070000_allow_own_sale_updates_with_reason.sql
-- =============================================================================

-- Helper function: returns true if the authenticated user is the staff member who recorded the sale row
CREATE OR REPLACE FUNCTION public.is_sale_record_owner(
  p_staff_name text,
  p_staff_id text DEFAULT NULL
)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.staff s
    WHERE auth.uid() IS NOT NULL
      AND (
        s.auth_user_id = auth.uid()
        OR s.id::text = auth.uid()::text
        OR lower(s.email) = lower(auth.jwt()->>'email')
        OR lower(s.email) = lower((SELECT email FROM auth.users WHERE id = auth.uid()))
      )
      AND (
        (p_staff_id IS NOT NULL AND s.id::text = trim(p_staff_id))
        OR (
          p_staff_name IS NOT NULL
          AND length(trim(p_staff_name)) > 0
          AND lower(trim(s.name)) = lower(trim(p_staff_name))
        )
      )
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_sale_record_owner(text, text) TO authenticated;

-- Update RLS policy on public.sales so:
-- 1. Strict Admins can update ANY user's sales record.
-- 2. Non-admin users can update ONLY sales records that they recorded themselves.
-- 3. Delete remains strictly Admin-only (sales_delete_admin).
DROP POLICY IF EXISTS "sales_update_admin" ON public.sales;
DROP POLICY IF EXISTS "sales_update_owner_or_admin" ON public.sales;

CREATE POLICY "sales_update_owner_or_admin"
  ON public.sales
  FOR UPDATE
  TO authenticated
  USING (
    public.is_strict_admin()
    OR public.is_sale_record_owner(COALESCE("Staff Name", staff), NULL)
  )
  WITH CHECK (
    public.is_strict_admin()
    OR public.is_sale_record_owner(COALESCE("Staff Name", staff), NULL)
  );
