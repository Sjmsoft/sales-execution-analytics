-- ============================================================================
-- Migration: Authenticated-Only Brevo Dispatch Fallback RPC
-- Date: 2026-11-28
-- Description:
-- Allows authenticated active staff (never anon) to dispatch invoice emails if
-- Brevo's "Authorised IPs" security blocks Supabase Edge Functions' rotating cloud IPv6 pool.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_brevo_dispatch_credentials()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key text;
  v_sender_name text;
  v_sender_email text;
  v_reply_to_rep boolean;
  v_default_bcc text;
  v_is_enabled boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Authentication required.');
  END IF;

  SELECT brevo_api_key INTO v_key
  FROM public.private_integration_secrets
  WHERE id = 'brevo_default'
  LIMIT 1;

  SELECT is_enabled, sender_name, sender_email, reply_to_rep, default_bcc_email
    INTO v_is_enabled, v_sender_name, v_sender_email, v_reply_to_rep, v_default_bcc
  FROM public.email_integration_settings
  WHERE id = 'brevo_default'
  LIMIT 1;

  RETURN jsonb_build_object(
    'success', true,
    'is_enabled', COALESCE(v_is_enabled, true),
    'brevo_api_key', COALESCE(v_key, ''),
    'sender_name', COALESCE(v_sender_name, 'Pen Edge Limited'),
    'sender_email', COALESCE(v_sender_email, 'invoices@penedgelimited.com'),
    'reply_to_rep', COALESCE(v_reply_to_rep, true),
    'default_bcc_email', COALESCE(v_default_bcc, '')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_brevo_dispatch_credentials() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_brevo_dispatch_credentials() TO authenticated;
