-- ============================================================================
-- Ensure public.outlet_types has all required columns, seed defaults safely,
-- and configure RLS so all authenticated users can read and Administrators
-- can create, update, and delete outlet types.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.outlet_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  key text NOT NULL,
  description text DEFAULT '',
  color text DEFAULT '#075544',
  sort_order integer DEFAULT 1,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Safely add any missing columns if the table already existed with a minimal schema
ALTER TABLE public.outlet_types ADD COLUMN IF NOT EXISTS name text;
ALTER TABLE public.outlet_types ADD COLUMN IF NOT EXISTS key text;
ALTER TABLE public.outlet_types ADD COLUMN IF NOT EXISTS description text DEFAULT '';
ALTER TABLE public.outlet_types ADD COLUMN IF NOT EXISTS color text DEFAULT '#075544';
ALTER TABLE public.outlet_types ADD COLUMN IF NOT EXISTS sort_order integer DEFAULT 1;
ALTER TABLE public.outlet_types ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
ALTER TABLE public.outlet_types ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.outlet_types ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Ensure defaults exist even if created_at / updated_at were created without DEFAULT previously
ALTER TABLE public.outlet_types ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE public.outlet_types ALTER COLUMN updated_at SET DEFAULT now();

-- Ensure unique key index (idempotent)
CREATE UNIQUE INDEX IF NOT EXISTS outlet_types_key_unique_idx
  ON public.outlet_types (lower(key))
  WHERE key IS NOT NULL;

ALTER TABLE public.outlet_types ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can view outlet types" ON public.outlet_types;
CREATE POLICY "Authenticated users can view outlet types"
  ON public.outlet_types
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins can manage outlet types" ON public.outlet_types;
CREATE POLICY "Admins can manage outlet types"
  ON public.outlet_types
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

-- Seed the 4 default outlet types if not already present (matched by key)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.outlet_types WHERE lower(coalesce(key, '')) = 'on-trade') THEN
    INSERT INTO public.outlet_types (name, key, description, color, sort_order, is_active, created_at, updated_at)
    VALUES ('ON-TRADE', 'on-trade', 'On-premise consumption venues (Bar, Restaurant, Hotel, Club)', '#E91E63', 1, true, now(), now());
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.outlet_types WHERE lower(coalesce(key, '')) = 'off-trade') THEN
    INSERT INTO public.outlet_types (name, key, description, color, sort_order, is_active, created_at, updated_at)
    VALUES ('OFF-TRADE', 'off-trade', 'Off-premise retail stores (Supermarket, Liquor Store, Grocery)', '#7C3AED', 2, true, now(), now());
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.outlet_types WHERE lower(coalesce(key, '')) = 'key_account') THEN
    INSERT INTO public.outlet_types (name, key, description, color, sort_order, is_active, created_at, updated_at)
    VALUES ('KEY ACCOUNT', 'key_account', 'Strategic high-volume key accounts & chain stores', '#D946EF', 3, true, now(), now());
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.outlet_types WHERE lower(coalesce(key, '')) = 'mt') THEN
    INSERT INTO public.outlet_types (name, key, description, color, sort_order, is_active, created_at, updated_at)
    VALUES ('Modern Trade', 'mt', 'Modern retail chains & hypermarkets', '#EC4899', 4, true, now(), now());
  END IF;
END $$;
