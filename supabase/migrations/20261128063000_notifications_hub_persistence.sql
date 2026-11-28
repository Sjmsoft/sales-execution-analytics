-- =============================================================================
-- Pen Edge Limited — Persistent & Targeted Notifications Hub
-- Migration: 20261128063000_notifications_hub_persistence.sql
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.app_notifications (
  id text PRIMARY KEY,
  title text NOT NULL,
  message text NOT NULL,
  type text NOT NULL DEFAULT 'system' CHECK (type IN ('target', 'broadcast', 'sale', 'visit', 'attendance', 'system')),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  link text,
  action_label text,
  category text,
  sender_id text,
  sender_name text,
  recipient_id text, -- NULL means broadcast / role-scoped / region-scoped
  target_role text,  -- NULL or 'all' means all roles
  target_region text, -- NULL or 'all' means all regions
  read_by text[] NOT NULL DEFAULT '{}',
  dismissed_by text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_app_notifications_created_at ON public.app_notifications(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_notifications_recipient ON public.app_notifications(recipient_id);

ALTER TABLE public.app_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "app_notifications_select_authenticated" ON public.app_notifications;
CREATE POLICY "app_notifications_select_authenticated"
  ON public.app_notifications
  FOR SELECT
  TO authenticated
  USING (
    recipient_id IS NULL
    OR recipient_id = auth.uid()::text
    OR sender_id = auth.uid()::text
    OR public.is_strict_admin()
  );

DROP POLICY IF EXISTS "app_notifications_insert_authenticated" ON public.app_notifications;
CREATE POLICY "app_notifications_insert_authenticated"
  ON public.app_notifications
  FOR INSERT
  TO authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "app_notifications_update_authenticated" ON public.app_notifications;
CREATE POLICY "app_notifications_update_authenticated"
  ON public.app_notifications
  FOR UPDATE
  TO authenticated
  USING (
    recipient_id IS NULL
    OR recipient_id = auth.uid()::text
    OR sender_id = auth.uid()::text
    OR public.is_strict_admin()
  );

DROP POLICY IF EXISTS "app_notifications_delete_authenticated" ON public.app_notifications;
CREATE POLICY "app_notifications_delete_authenticated"
  ON public.app_notifications
  FOR DELETE
  TO authenticated
  USING (
    recipient_id = auth.uid()::text
    OR sender_id = auth.uid()::text
    OR public.is_strict_admin()
  );
