-- ============================================================================
-- Organization-wide Company Details table (PenEdge Limited)
-- Readable by all authenticated staff (for invoices & reports);
-- Editable strictly by Administrators.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.company_settings (
  id text PRIMARY KEY DEFAULT 'default',
  company_name text NOT NULL,
  address text NOT NULL,
  email text NOT NULL,
  phone text NOT NULL,
  website text,
  rc_number text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);

ALTER TABLE public.company_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can view company settings" ON public.company_settings;
CREATE POLICY "Authenticated users can view company settings"
  ON public.company_settings
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins can manage company settings" ON public.company_settings;
CREATE POLICY "Admins can manage company settings"
  ON public.company_settings
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.staff s
      LEFT JOIN public.user_roles ur
        ON ur.id::text = s.assigned_role::text
        OR lower(ur.key) = lower(coalesce(s.assigned_role::text, ''))
      WHERE (s.auth_user_id = auth.uid() OR lower(s.email) = lower(auth.jwt() ->> 'email'))
        AND (
          lower(coalesce(ur.key, s.assigned_role::text, '')) IN ('administrator', 'admin')
          OR lower(coalesce(ur.name, '')) LIKE '%admin%'
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.staff s
      LEFT JOIN public.user_roles ur
        ON ur.id::text = s.assigned_role::text
        OR lower(ur.key) = lower(coalesce(s.assigned_role::text, ''))
      WHERE (s.auth_user_id = auth.uid() OR lower(s.email) = lower(auth.jwt() ->> 'email'))
        AND (
          lower(coalesce(ur.key, s.assigned_role::text, '')) IN ('administrator', 'admin')
          OR lower(coalesce(ur.name, '')) LIKE '%admin%'
        )
    )
  );

INSERT INTO public.company_settings (id, company_name, address, email, phone, updated_by)
VALUES (
  'default',
  'PenEdge Limited',
  'Block 1, Plot 8 The Rock Drive, Lekki Phase 1, Lagos, Nigeria',
  'Penedgeltd@gmail.com',
  '234-707-1739697',
  'System Seed'
)
ON CONFLICT (id) DO NOTHING;
