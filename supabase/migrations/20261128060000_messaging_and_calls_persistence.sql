-- =============================================================================
-- Pen Edge Limited — Field Communications, Messaging & Calls Persistence
-- Migration: 20261128060000_messaging_and_calls_persistence.sql
-- =============================================================================

-- 1. Global Communications Policy Settings (Singleton row id = 1)
CREATE TABLE IF NOT EXISTS public.messaging_module_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.messaging_module_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "messaging_settings_select_authenticated" ON public.messaging_module_settings;
CREATE POLICY "messaging_settings_select_authenticated"
  ON public.messaging_module_settings
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "messaging_settings_write_admin" ON public.messaging_module_settings;
CREATE POLICY "messaging_settings_write_admin"
  ON public.messaging_module_settings
  FOR ALL
  TO authenticated
  USING (public.is_strict_admin())
  WITH CHECK (public.is_strict_admin());

-- 2. Conversations Table (Direct 1-on-1, Territory Hubs, Broadcast Bulletins)
CREATE TABLE IF NOT EXISTS public.chat_conversations (
  id text PRIMARY KEY,
  type text NOT NULL DEFAULT 'direct' CHECK (type IN ('direct', 'channel', 'announcement')),
  title text NOT NULL,
  description text,
  avatar text,
  participant_ids text[] NOT NULL DEFAULT '{}',
  is_pinned boolean NOT NULL DEFAULT false,
  is_broadcast boolean NOT NULL DEFAULT false,
  channel_category text CHECK (channel_category IN ('announcements', 'regions', 'field_operations', 'direct')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chat_conversations_updated_at ON public.chat_conversations(updated_at DESC);

ALTER TABLE public.chat_conversations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "chat_conversations_select_authenticated" ON public.chat_conversations;
CREATE POLICY "chat_conversations_select_authenticated"
  ON public.chat_conversations
  FOR SELECT
  TO authenticated
  USING (
    type IN ('announcement', 'channel')
    OR (auth.uid()::text = ANY(participant_ids))
    OR public.is_strict_admin()
  );

DROP POLICY IF EXISTS "chat_conversations_insert_authenticated" ON public.chat_conversations;
CREATE POLICY "chat_conversations_insert_authenticated"
  ON public.chat_conversations
  FOR INSERT
  TO authenticated
  WITH CHECK (
    type IN ('announcement', 'channel')
    OR (auth.uid()::text = ANY(participant_ids))
    OR public.is_strict_admin()
  );

DROP POLICY IF EXISTS "chat_conversations_update_authenticated" ON public.chat_conversations;
CREATE POLICY "chat_conversations_update_authenticated"
  ON public.chat_conversations
  FOR UPDATE
  TO authenticated
  USING (
    type IN ('announcement', 'channel')
    OR (auth.uid()::text = ANY(participant_ids))
    OR public.is_strict_admin()
  );

-- 3. Chat Messages & Call Logs Table
CREATE TABLE IF NOT EXISTS public.chat_messages (
  id text PRIMARY KEY,
  conversation_id text NOT NULL,
  sender_id text NOT NULL,
  sender_name text NOT NULL,
  sender_role text NOT NULL,
  sender_avatar text,
  content text NOT NULL DEFAULT '',
  type text NOT NULL DEFAULT 'text' CHECK (type IN ('text', 'announcement', 'call_log', 'location', 'voice_note')),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'urgent', 'broadcast')),
  status text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'delivered', 'read')),
  reactions jsonb NOT NULL DEFAULT '{}'::jsonb,
  reply_to jsonb,
  attachments jsonb,
  is_push_notification boolean NOT NULL DEFAULT false,
  target_scope jsonb,
  read_by text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_conv_created ON public.chat_messages(conversation_id, created_at ASC);

ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "chat_messages_select_authenticated" ON public.chat_messages;
CREATE POLICY "chat_messages_select_authenticated"
  ON public.chat_messages
  FOR SELECT
  TO authenticated
  USING (
    conversation_id LIKE 'conv-announcements%'
    OR conversation_id LIKE 'conv-hub-%'
    OR conversation_id LIKE 'conv-group-%'
    OR conversation_id LIKE ('%' || auth.uid()::text || '%')
    OR sender_id = auth.uid()::text
    OR public.is_strict_admin()
  );

DROP POLICY IF EXISTS "chat_messages_insert_authenticated" ON public.chat_messages;
CREATE POLICY "chat_messages_insert_authenticated"
  ON public.chat_messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    sender_id = auth.uid()::text
    OR public.is_strict_admin()
  );

DROP POLICY IF EXISTS "chat_messages_update_authenticated" ON public.chat_messages;
CREATE POLICY "chat_messages_update_authenticated"
  ON public.chat_messages
  FOR UPDATE
  TO authenticated
  USING (
    conversation_id LIKE 'conv-announcements%'
    OR conversation_id LIKE 'conv-hub-%'
    OR conversation_id LIKE 'conv-group-%'
    OR conversation_id LIKE ('%' || auth.uid()::text || '%')
    OR sender_id = auth.uid()::text
    OR public.is_strict_admin()
  );

DROP POLICY IF EXISTS "chat_messages_delete_authenticated" ON public.chat_messages;
CREATE POLICY "chat_messages_delete_authenticated"
  ON public.chat_messages
  FOR DELETE
  TO authenticated
  USING (
    sender_id = auth.uid()::text
    OR conversation_id LIKE ('%' || auth.uid()::text || '%')
    OR public.is_strict_admin()
  );
