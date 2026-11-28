-- ============================================================================
-- Migration: Brevo Transactional Email Integration & Sent Invoice Audit Logs
-- Date: 2026-11-25
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.email_integration_settings (
  id text PRIMARY KEY DEFAULT 'brevo_default',
  provider text NOT NULL DEFAULT 'brevo',
  is_enabled boolean NOT NULL DEFAULT true,
  brevo_api_key text,
  sender_name text NOT NULL DEFAULT 'Pen Edge Limited',
  sender_email text NOT NULL DEFAULT 'invoices@penedgelimited.com',
  reply_to_rep boolean NOT NULL DEFAULT true,
  default_bcc_email text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);

ALTER TABLE public.email_integration_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow authenticated read email_integration_settings" ON public.email_integration_settings;
CREATE POLICY "Allow authenticated read email_integration_settings"
  ON public.email_integration_settings FOR SELECT
  TO authenticated, anon
  USING (true);

DROP POLICY IF EXISTS "Allow authenticated upsert email_integration_settings" ON public.email_integration_settings;
CREATE POLICY "Allow authenticated upsert email_integration_settings"
  ON public.email_integration_settings FOR INSERT
  TO authenticated, anon
  WITH CHECK (true);

DROP POLICY IF EXISTS "Allow authenticated update email_integration_settings" ON public.email_integration_settings;
CREATE POLICY "Allow authenticated update email_integration_settings"
  ON public.email_integration_settings FOR UPDATE
  TO authenticated, anon
  USING (true)
  WITH CHECK (true);

CREATE TABLE IF NOT EXISTS public.invoice_email_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id text,
  sale_reference text,
  invoice_number text NOT NULL,
  outlet_name text,
  recipient_email text NOT NULL,
  cc_email text,
  sent_by_name text,
  sent_by_email text,
  brevo_message_id text,
  status text NOT NULL DEFAULT 'sent',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.invoice_email_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow authenticated select invoice_email_logs" ON public.invoice_email_logs;
CREATE POLICY "Allow authenticated select invoice_email_logs"
  ON public.invoice_email_logs FOR SELECT
  TO authenticated, anon
  USING (true);

DROP POLICY IF EXISTS "Allow authenticated insert invoice_email_logs" ON public.invoice_email_logs;
CREATE POLICY "Allow authenticated insert invoice_email_logs"
  ON public.invoice_email_logs FOR INSERT
  TO authenticated, anon
  WITH CHECK (true);

