-- ============================================================================
-- Migration: Refine chat_conversations RLS for staff.id vs auth.uid() & channels
-- Ensures direct messages work whether participant_ids stores staff.id or auth_user_id,
-- allows active staff to post/update regional channels, and keeps announcement broadcasts
-- restricted to Management & Administrators.
-- Safe to run multiple times (idempotent).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_conversation_participant(p_participant_ids text[])
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    auth.uid()::text = ANY(COALESCE(p_participant_ids, ARRAY[]::text[]))
    OR EXISTS (
      SELECT 1
      FROM public.staff s
      WHERE (
        s.auth_user_id = auth.uid()
        OR lower(s.email) = lower(auth.jwt()->>'email')
      )
      AND COALESCE(s.is_active, true) = true
      AND s.id::text = ANY(COALESCE(p_participant_ids, ARRAY[]::text[]))
    )
  );
$$;

REVOKE ALL ON FUNCTION public.is_conversation_participant(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_conversation_participant(text[]) TO authenticated;

DO $$
BEGIN
  IF to_regclass('public.chat_conversations') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "chat_conversations_select_authenticated" ON public.chat_conversations';
    EXECUTE 'DROP POLICY IF EXISTS "chat_conversations_insert_authenticated" ON public.chat_conversations';
    EXECUTE 'DROP POLICY IF EXISTS "chat_conversations_update_authenticated" ON public.chat_conversations';

    EXECUTE '
      CREATE POLICY "chat_conversations_select_authenticated"
        ON public.chat_conversations FOR SELECT
        TO authenticated
        USING (
          type IN (''announcement'', ''channel'')
          OR public.is_conversation_participant(participant_ids)
          OR public.is_strict_admin()
        )
    ';

    EXECUTE '
      CREATE POLICY "chat_conversations_insert_authenticated"
        ON public.chat_conversations FOR INSERT
        TO authenticated
        WITH CHECK (
          (type = ''direct'' AND public.is_conversation_participant(participant_ids))
          OR (type = ''channel'' AND auth.uid() IS NOT NULL)
          OR (type = ''announcement'' AND (public.is_strict_admin() OR public.is_management_role()))
          OR public.is_strict_admin()
        )
    ';

    EXECUTE '
      CREATE POLICY "chat_conversations_update_authenticated"
        ON public.chat_conversations FOR UPDATE
        TO authenticated
        USING (
          (type = ''direct'' AND public.is_conversation_participant(participant_ids))
          OR (type = ''channel'' AND auth.uid() IS NOT NULL)
          OR (type = ''announcement'' AND (public.is_strict_admin() OR public.is_management_role()))
          OR public.is_strict_admin()
        )
        WITH CHECK (
          (type = ''direct'' AND public.is_conversation_participant(participant_ids))
          OR (type = ''channel'' AND auth.uid() IS NOT NULL)
          OR (type = ''announcement'' AND (public.is_strict_admin() OR public.is_management_role()))
          OR public.is_strict_admin()
        )
    ';
  END IF;
END $$;
