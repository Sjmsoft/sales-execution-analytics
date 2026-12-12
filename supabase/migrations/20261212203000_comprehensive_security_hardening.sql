-- ============================================================================
-- Migration: Comprehensive Security Hardening
-- 1. Drop get_brevo_dispatch_credentials() RPC so Brevo API key NEVER leaves the server.
-- 2. Add is_management_role() helper for role-based RLS checks.
-- 3. Restrict public.targets INSERT/UPDATE to Management & Administrators.
-- 4. Restrict public.chat_conversations announcement/channel writes to Management & Admins.
-- Safe to run multiple times (idempotent).
-- ============================================================================

-- 1. Drop browser-accessible Brevo secret RPC
DROP FUNCTION IF EXISTS public.get_brevo_dispatch_credentials();

-- 2. Management role helper (Admin, NSM, RSM, TM / Sales Executive, or any role with can_assign_targets)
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
          'regional_sales_manager',
          'rsm',
          'sales_executive',
          'tm',
          'trade_manager',
          'hr',
          'human_resources'
        )
        OR s.role IN (1, 2, 3, 4)
      )
  );
$$;

REVOKE ALL ON FUNCTION public.is_management_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_management_role() TO authenticated;

-- 3. Harden public.targets RLS: only Management/Admins can create or modify targets
DO $$
BEGIN
  IF to_regclass('public.targets') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "targets_insert_authenticated" ON public.targets';
    EXECUTE 'DROP POLICY IF EXISTS "targets_update_authenticated" ON public.targets';
    EXECUTE 'DROP POLICY IF EXISTS "targets_insert_management" ON public.targets';
    EXECUTE 'DROP POLICY IF EXISTS "targets_update_management" ON public.targets';

    EXECUTE '
      CREATE POLICY "targets_insert_management"
        ON public.targets FOR INSERT
        TO authenticated
        WITH CHECK (public.is_strict_admin() OR public.is_management_role())
    ';

    EXECUTE '
      CREATE POLICY "targets_update_management"
        ON public.targets FOR UPDATE
        TO authenticated
        USING (public.is_strict_admin() OR public.is_management_role())
        WITH CHECK (public.is_strict_admin() OR public.is_management_role())
    ';
  END IF;
END $$;

-- 4. Harden public.chat_conversations RLS: restrict announcement/channel writes to Management/Admins
DO $$
BEGIN
  IF to_regclass('public.chat_conversations') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "chat_conversations_insert_authenticated" ON public.chat_conversations';
    EXECUTE 'DROP POLICY IF EXISTS "chat_conversations_update_authenticated" ON public.chat_conversations';

    EXECUTE '
      CREATE POLICY "chat_conversations_insert_authenticated"
        ON public.chat_conversations FOR INSERT
        TO authenticated
        WITH CHECK (
          (type = ''direct'' AND auth.uid()::text = ANY(participant_ids))
          OR (type IN (''announcement'', ''channel'') AND (public.is_strict_admin() OR public.is_management_role()))
          OR public.is_strict_admin()
        )
    ';

    EXECUTE '
      CREATE POLICY "chat_conversations_update_authenticated"
        ON public.chat_conversations FOR UPDATE
        TO authenticated
        USING (
          (type = ''direct'' AND auth.uid()::text = ANY(participant_ids))
          OR (type IN (''announcement'', ''channel'') AND (public.is_strict_admin() OR public.is_management_role()))
          OR public.is_strict_admin()
        )
        WITH CHECK (
          (type = ''direct'' AND auth.uid()::text = ANY(participant_ids))
          OR (type IN (''announcement'', ''channel'') AND (public.is_strict_admin() OR public.is_management_role()))
          OR public.is_strict_admin()
        )
    ';
  END IF;
END $$;
