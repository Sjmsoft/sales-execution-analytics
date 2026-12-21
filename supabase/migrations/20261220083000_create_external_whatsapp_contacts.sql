-- ============================================================================
-- Migration: External WhatsApp Contacts for TMM, NSM, HR & Admin
-- Stores external WhatsApp numbers (suppliers, agencies, distributors, outlet
-- owners, partners) for outbound WhatsApp communications.
-- Safe to run multiple times (idempotent).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.external_whatsapp_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  phone text NOT NULL,
  category text NOT NULL DEFAULT 'General',
  notes text,
  added_by_id text,
  added_by_name text,
  added_by_role text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_external_whatsapp_contacts_created_at
  ON public.external_whatsapp_contacts (created_at DESC);

ALTER TABLE public.external_whatsapp_contacts ENABLE ROW LEVEL SECURITY;

-- Helper: returns true if current user is Admin, HR, NSM, or TMM
CREATE OR REPLACE FUNCTION public.can_manage_external_whatsapp()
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
          'nsm',
          'trade_marketing_manager',
          'tmm'
        )
        OR s.role IN (1, 2, 3, 8)
      )
  );
$$;

REVOKE ALL ON FUNCTION public.can_manage_external_whatsapp() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_external_whatsapp() TO authenticated;

DROP POLICY IF EXISTS "external_whatsapp_select_allowed" ON public.external_whatsapp_contacts;
CREATE POLICY "external_whatsapp_select_allowed"
  ON public.external_whatsapp_contacts FOR SELECT
  TO authenticated
  USING (public.is_strict_admin() OR public.can_manage_external_whatsapp());

DROP POLICY IF EXISTS "external_whatsapp_insert_allowed" ON public.external_whatsapp_contacts;
CREATE POLICY "external_whatsapp_insert_allowed"
  ON public.external_whatsapp_contacts FOR INSERT
  TO authenticated
  WITH CHECK (public.is_strict_admin() OR public.can_manage_external_whatsapp());

DROP POLICY IF EXISTS "external_whatsapp_update_allowed" ON public.external_whatsapp_contacts;
CREATE POLICY "external_whatsapp_update_allowed"
  ON public.external_whatsapp_contacts FOR UPDATE
  TO authenticated
  USING (public.is_strict_admin() OR public.can_manage_external_whatsapp())
  WITH CHECK (public.is_strict_admin() OR public.can_manage_external_whatsapp());

DROP POLICY IF EXISTS "external_whatsapp_delete_allowed" ON public.external_whatsapp_contacts;
CREATE POLICY "external_whatsapp_delete_allowed"
  ON public.external_whatsapp_contacts FOR DELETE
  TO authenticated
  USING (public.is_strict_admin() OR public.can_manage_external_whatsapp());
