-- ============================================================================
-- Migration: Server-Only Brevo Secret Vault & Role-Based RLS Hardening
-- Date: 2026-11-28
-- ============================================================================

-- 1. Strict Administrator Helper (Excludes HR, NSM, and Anon)
CREATE OR REPLACE FUNCTION public.is_strict_admin()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.staff s
    LEFT JOIN public.user_roles ur ON ur.id = s.assigned_role
    WHERE auth.uid() IS NOT NULL
      AND (
        s.auth_user_id = auth.uid()
        OR lower(s.email) = lower(auth.jwt()->>'email')
        OR lower(s.email) = lower((SELECT email FROM auth.users WHERE id = auth.uid()))
      )
      AND COALESCE(s.is_active, true) = true
      AND (
        lower(COALESCE(ur.key, '')) IN ('administrator', 'admin')
        OR lower(COALESCE(ur.name, '')) LIKE '%admin%'
        OR s.role = 1
        OR s.assigned_role IN (
          'a0000000-0000-4000-8000-000000000001',
          '21d906a9-2842-4f97-a7ca-7345ee70432a'
        )
      )
      AND lower(COALESCE(ur.key, '')) NOT IN ('hr', 'human_resources')
      AND s.assigned_role <> 'a0000000-0000-4000-8000-000000000002'
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_strict_admin() TO authenticated;

-- 2. Private Server-Only Secrets Table (Zero access for anon or authenticated browser clients)
CREATE TABLE IF NOT EXISTS public.private_integration_secrets (
  id text PRIMARY KEY DEFAULT 'brevo_default',
  brevo_api_key text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);

ALTER TABLE public.private_integration_secrets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.private_integration_secrets FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.private_integration_secrets TO service_role;

-- 3. Move any existing brevo_api_key out of public.email_integration_settings into private_integration_secrets
ALTER TABLE public.email_integration_settings
  ADD COLUMN IF NOT EXISTS has_api_key boolean NOT NULL DEFAULT false;

DO $$
DECLARE
  v_existing_key text;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'email_integration_settings'
      AND column_name = 'brevo_api_key'
  ) THEN
    SELECT brevo_api_key INTO v_existing_key
    FROM public.email_integration_settings
    WHERE id = 'brevo_default'
    LIMIT 1;

    IF v_existing_key IS NOT NULL AND length(trim(v_existing_key)) > 0 THEN
      INSERT INTO public.private_integration_secrets (id, brevo_api_key, updated_at, updated_by)
      VALUES ('brevo_default', trim(v_existing_key), now(), 'Migration')
      ON CONFLICT (id) DO UPDATE
      SET brevo_api_key = EXCLUDED.brevo_api_key,
          updated_at = now();

      UPDATE public.email_integration_settings
      SET has_api_key = true
      WHERE id = 'brevo_default';
    END IF;

    ALTER TABLE public.email_integration_settings
      DROP COLUMN brevo_api_key;
  END IF;
END $$;

--Ensure default row exists in email_integration_settings
INSERT INTO public.email_integration_settings (id, provider, is_enabled, has_api_key, sender_name, sender_email, reply_to_rep)
VALUES (
  'brevo_default',
  'brevo',
  true,
  EXISTS (SELECT 1 FROM public.private_integration_secrets WHERE id = 'brevo_default' AND length(trim(COALESCE(brevo_api_key, ''))) > 0),
  'Pen Edge Limited',
  'invoices@penedgelimited.com',
  true
)
ON CONFLICT (id) DO NOTHING;

-- 4. Admin-Only SECURITY DEFINER RPC to set/rotate the Brevo API key on the server
CREATE OR REPLACE FUNCTION public.admin_set_brevo_api_key(p_api_key text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean text := trim(COALESCE(p_api_key, ''));
BEGIN
  IF NOT public.is_strict_admin() THEN
    RAISE EXCEPTION 'Only System Administrators can update the email API key.';
  END IF;

  INSERT INTO public.private_integration_secrets (id, brevo_api_key, updated_at, updated_by)
  VALUES ('brevo_default', NULLIF(v_clean, ''), now(), auth.uid()::text)
  ON CONFLICT (id) DO UPDATE
  SET brevo_api_key = EXCLUDED.brevo_api_key,
      updated_at = now(),
      updated_by = auth.uid()::text;

  INSERT INTO public.email_integration_settings (id, provider, is_enabled, has_api_key, updated_at)
  VALUES ('brevo_default', 'brevo', true, length(v_clean) > 0, now())
  ON CONFLICT (id) DO UPDATE
  SET has_api_key = (length(v_clean) > 0),
      updated_at = now();

  RETURN jsonb_build_object('success', true, 'has_api_key', length(v_clean) > 0);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_brevo_api_key(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_brevo_api_key(text) TO authenticated;

-- 5. Harden RLS on public.email_integration_settings (No anon access; only strict admin can write)
DROP POLICY IF EXISTS "Allow authenticated read email_integration_settings" ON public.email_integration_settings;
DROP POLICY IF EXISTS "Allow authenticated upsert email_integration_settings" ON public.email_integration_settings;
DROP POLICY IF EXISTS "Allow authenticated update email_integration_settings" ON public.email_integration_settings;
DROP POLICY IF EXISTS "email_integration_settings_select" ON public.email_integration_settings;
DROP POLICY IF EXISTS "email_integration_settings_admin_write" ON public.email_integration_settings;

REVOKE ALL ON public.email_integration_settings FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.email_integration_settings TO authenticated;

CREATE POLICY "email_integration_settings_select"
  ON public.email_integration_settings FOR SELECT
  TO authenticated
  USING (auth.uid() IS NOT NULL);

CREATE POLICY "email_integration_settings_admin_write"
  ON public.email_integration_settings FOR ALL
  TO authenticated
  USING (public.is_strict_admin())
  WITH CHECK (public.is_strict_admin());

-- 6. Harden RLS on public.invoice_email_logs (Remove anon access)
DROP POLICY IF EXISTS "Allow authenticated select invoice_email_logs" ON public.invoice_email_logs;
DROP POLICY IF EXISTS "Allow authenticated insert invoice_email_logs" ON public.invoice_email_logs;
DROP POLICY IF EXISTS "invoice_email_logs_select" ON public.invoice_email_logs;
DROP POLICY IF EXISTS "invoice_email_logs_insert" ON public.invoice_email_logs;

REVOKE ALL ON public.invoice_email_logs FROM anon;
GRANT SELECT, INSERT ON public.invoice_email_logs TO authenticated;

CREATE POLICY "invoice_email_logs_select"
  ON public.invoice_email_logs FOR SELECT
  TO authenticated
  USING (auth.uid() IS NOT NULL);

CREATE POLICY "invoice_email_logs_insert"
  ON public.invoice_email_logs FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL);

-- 7. Harden RLS on public.drink_types, public.price_categories, and public.pricing_history
--    (Any authenticated user can read product catalog; only strict Admin can create/edit/delete prices or clear history)
DROP POLICY IF EXISTS "Allow select for all on drink_types" ON public.drink_types;
DROP POLICY IF EXISTS "Allow insert for all on drink_types" ON public.drink_types;
DROP POLICY IF EXISTS "Allow update for all on drink_types" ON public.drink_types;
DROP POLICY IF EXISTS "Allow delete for all on drink_types" ON public.drink_types;
DROP POLICY IF EXISTS "drink_types_select" ON public.drink_types;
DROP POLICY IF EXISTS "drink_types_write" ON public.drink_types;

REVOKE INSERT, UPDATE, DELETE ON public.drink_types FROM anon;

CREATE POLICY "drink_types_select"
  ON public.drink_types FOR SELECT
  TO authenticated
  USING (auth.uid() IS NOT NULL);

CREATE POLICY "drink_types_write"
  ON public.drink_types FOR ALL
  TO authenticated
  USING (public.is_strict_admin())
  WITH CHECK (public.is_strict_admin());

DO $$
BEGIN
  IF to_regclass('public.price_categories') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "Allow select for all on price_categories" ON public.price_categories';
    EXECUTE 'DROP POLICY IF EXISTS "Allow write for all on price_categories" ON public.price_categories';
    EXECUTE 'DROP POLICY IF EXISTS "price_categories_select" ON public.price_categories';
    EXECUTE 'DROP POLICY IF EXISTS "price_categories_write" ON public.price_categories';
    EXECUTE 'REVOKE INSERT, UPDATE, DELETE ON public.price_categories FROM anon';
    EXECUTE 'CREATE POLICY "price_categories_select" ON public.price_categories FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL)';
    EXECUTE 'CREATE POLICY "price_categories_write" ON public.price_categories FOR ALL TO authenticated USING (public.is_strict_admin()) WITH CHECK (public.is_strict_admin())';
  END IF;
END $$;

DROP POLICY IF EXISTS "Allow select for all on pricing_history" ON public.pricing_history;
DROP POLICY IF EXISTS "Allow insert for all on pricing_history" ON public.pricing_history;
DROP POLICY IF EXISTS "Allow update for all on pricing_history" ON public.pricing_history;
DROP POLICY IF EXISTS "Allow delete for all on pricing_history" ON public.pricing_history;
DROP POLICY IF EXISTS "pricing_history_select" ON public.pricing_history;
DROP POLICY IF EXISTS "pricing_history_write" ON public.pricing_history;

REVOKE ALL ON public.pricing_history FROM anon;

CREATE POLICY "pricing_history_select"
  ON public.pricing_history FOR SELECT
  TO authenticated
  USING (public.is_strict_admin());

CREATE POLICY "pricing_history_write"
  ON public.pricing_history FOR ALL
  TO authenticated
  USING (public.is_strict_admin())
  WITH CHECK (public.is_strict_admin());

-- 8. Harden RLS on public.sales (No anon access; authenticated staff can read/insert; only strict Admin can update/delete)
DROP POLICY IF EXISTS "Allow select for all" ON public.sales;
DROP POLICY IF EXISTS "Allow insert for authenticated" ON public.sales;
DROP POLICY IF EXISTS "Allow update for authenticated" ON public.sales;
DROP POLICY IF EXISTS "Allow delete for authenticated" ON public.sales;
DROP POLICY IF EXISTS "sales_select_authenticated" ON public.sales;
DROP POLICY IF EXISTS "sales_insert_authenticated" ON public.sales;
DROP POLICY IF EXISTS "sales_update_admin" ON public.sales;
DROP POLICY IF EXISTS "sales_delete_admin" ON public.sales;

REVOKE ALL ON public.sales FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sales TO authenticated;

CREATE POLICY "sales_select_authenticated"
  ON public.sales FOR SELECT
  TO authenticated
  USING (auth.uid() IS NOT NULL);

CREATE POLICY "sales_insert_authenticated"
  ON public.sales FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY "sales_update_admin"
  ON public.sales FOR UPDATE
  TO authenticated
  USING (public.is_strict_admin())
  WITH CHECK (public.is_strict_admin());

CREATE POLICY "sales_delete_admin"
  ON public.sales FOR DELETE
  TO authenticated
  USING (public.is_strict_admin());

-- 9. Harden RLS on public.targets (No anon access; authenticated can read/insert/update; only strict Admin can delete)
DROP POLICY IF EXISTS "Allow select for all" ON public.targets;
DROP POLICY IF EXISTS "Allow insert for all" ON public.targets;
DROP POLICY IF EXISTS "Allow update for all" ON public.targets;
DROP POLICY IF EXISTS "Allow delete for all" ON public.targets;
DROP POLICY IF EXISTS "targets_select_authenticated" ON public.targets;
DROP POLICY IF EXISTS "targets_insert_authenticated" ON public.targets;
DROP POLICY IF EXISTS "targets_update_authenticated" ON public.targets;
DROP POLICY IF EXISTS "targets_delete_admin" ON public.targets;

REVOKE ALL ON public.targets FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.targets TO authenticated;

CREATE POLICY "targets_select_authenticated"
  ON public.targets FOR SELECT
  TO authenticated
  USING (auth.uid() IS NOT NULL);

CREATE POLICY "targets_insert_authenticated"
  ON public.targets FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY "targets_update_authenticated"
  ON public.targets FOR UPDATE
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY "targets_delete_admin"
  ON public.targets FOR DELETE
  TO authenticated
  USING (public.is_strict_admin());
