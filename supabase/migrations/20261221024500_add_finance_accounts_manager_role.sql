-- ============================================================================
-- Migration: Add Finance & Accounts Manager (FIN) Role & Accounting Tables
-- 1. Inserts "Finance & Accounts Manager" (finance_accounts_manager / FIN).
-- 2. Updates can_manage_inventory() & is_management_role() to include FIN.
-- 3. Creates can_manage_finance() RLS helper (Admin & FIN).
-- 4. Creates credit_notes, purchase_orders, bank_accounts, bank_transactions
--    with RLS policies.
-- Safe to run multiple times (idempotent).
-- ============================================================================

-- 1. Insert Finance & Accounts Manager role into public.user_roles
INSERT INTO public.user_roles (
  id,
  key,
  name,
  hierarchy_level,
  sort_order,
  can_manage_staff,
  can_assign_targets,
  can_view_all_sales,
  description
)
VALUES (
  'a0000000-0000-4000-8000-000000000009',
  'finance_accounts_manager',
  'Finance & Accounts Manager',
  2,
  5,
  false,
  false,
  true,
  'Invoicing, credit notes, purchase orders, inventory tracking, bank reconciliation, P&L/BS/CF.'
)
ON CONFLICT (key) DO UPDATE SET
  name = EXCLUDED.name,
  hierarchy_level = EXCLUDED.hierarchy_level,
  sort_order = EXCLUDED.sort_order,
  can_view_all_sales = EXCLUDED.can_view_all_sales,
  description = EXCLUDED.description;

-- 2. Finance RLS helper (Admin & Finance & Accounts Manager)
CREATE OR REPLACE FUNCTION public.can_manage_finance()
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
          'finance_accounts_manager',
          'fin',
          'accountant',
          'a0000000-0000-4000-8000-000000000001',
          'a0000000-0000-4000-8000-000000000009'
        )
        OR s.role IN (1, 9)
      )
  );
$$;

REVOKE ALL ON FUNCTION public.can_manage_finance() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_finance() TO authenticated;

-- 3. Update can_manage_inventory() to include Finance & Accounts Manager (FIN)
CREATE OR REPLACE FUNCTION public.can_manage_inventory()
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
          'national_sales_manager',
          'nsm',
          'finance_accounts_manager',
          'fin',
          'accountant',
          'a0000000-0000-4000-8000-000000000001',
          'a0000000-0000-4000-8000-000000000003',
          'a0000000-0000-4000-8000-000000000009'
        )
        OR s.role IN (1, 3, 9)
      )
  );
$$;

REVOKE ALL ON FUNCTION public.can_manage_inventory() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_inventory() TO authenticated;

-- 4. Update is_management_role() to include FIN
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
          'trade_marketing_manager',
          'tmm',
          'finance_accounts_manager',
          'fin',
          'accountant',
          'regional_sales_manager',
          'rsm',
          'sales_executive',
          'tm',
          'trade_manager',
          'hr',
          'human_resources'
        )
        OR s.role IN (1, 2, 3, 4, 8, 9)
      )
  );
$$;

REVOKE ALL ON FUNCTION public.is_management_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_management_role() TO authenticated;

-- 5. Credit Notes table
CREATE TABLE IF NOT EXISTS public.credit_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  credit_note_no text UNIQUE NOT NULL,
  outlet_id text,
  outlet_name text NOT NULL,
  sale_reference text,
  amount numeric(14, 2) NOT NULL DEFAULT 0,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'applied', 'void')),
  issued_by_id text,
  issued_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.credit_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "credit_notes_all_finance" ON public.credit_notes;
CREATE POLICY "credit_notes_all_finance"
  ON public.credit_notes FOR ALL
  TO authenticated
  USING (public.is_strict_admin() OR public.can_manage_finance())
  WITH CHECK (public.is_strict_admin() OR public.can_manage_finance());

-- 6. Purchase Orders table
CREATE TABLE IF NOT EXISTS public.purchase_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  po_number text UNIQUE NOT NULL,
  supplier_name text NOT NULL,
  warehouse_id uuid REFERENCES public.warehouses(id) ON DELETE SET NULL,
  product_id text NOT NULL,
  product_name text NOT NULL,
  quantity_bottles integer NOT NULL DEFAULT 0,
  bottles_per_case integer NOT NULL DEFAULT 12,
  unit_cost numeric(12, 2) NOT NULL DEFAULT 0,
  total_amount numeric(14, 2) NOT NULL DEFAULT 0,
  expected_date date,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'ordered', 'received', 'cancelled')),
  notes text,
  created_by_id text,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.purchase_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "purchase_orders_all_finance" ON public.purchase_orders;
CREATE POLICY "purchase_orders_all_finance"
  ON public.purchase_orders FOR ALL
  TO authenticated
  USING (public.is_strict_admin() OR public.can_manage_finance())
  WITH CHECK (public.is_strict_admin() OR public.can_manage_finance());

-- 7. Bank Accounts table
CREATE TABLE IF NOT EXISTS public.bank_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_name text NOT NULL,
  account_name text NOT NULL,
  account_number text NOT NULL,
  currency text NOT NULL DEFAULT 'NGN',
  opening_balance numeric(14, 2) NOT NULL DEFAULT 0,
  current_balance numeric(14, 2) NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.bank_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bank_accounts_all_finance" ON public.bank_accounts;
CREATE POLICY "bank_accounts_all_finance"
  ON public.bank_accounts FOR ALL
  TO authenticated
  USING (public.is_strict_admin() OR public.can_manage_finance())
  WITH CHECK (public.is_strict_admin() OR public.can_manage_finance());

-- 8. Bank Transactions table (reconciliation)
CREATE TABLE IF NOT EXISTS public.bank_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_account_id uuid NOT NULL REFERENCES public.bank_accounts(id) ON DELETE CASCADE,
  txn_date date NOT NULL DEFAULT CURRENT_DATE,
  txn_type text NOT NULL CHECK (txn_type IN ('credit', 'debit')),
  category text NOT NULL DEFAULT 'Operating',
  reference_no text,
  description text NOT NULL,
  amount numeric(14, 2) NOT NULL DEFAULT 0,
  reconciled boolean NOT NULL DEFAULT false,
  reconciled_at timestamptz,
  reconciled_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bank_transactions_account_date
  ON public.bank_transactions (bank_account_id, txn_date DESC);

ALTER TABLE public.bank_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bank_transactions_all_finance" ON public.bank_transactions;
CREATE POLICY "bank_transactions_all_finance"
  ON public.bank_transactions FOR ALL
  TO authenticated
  USING (public.is_strict_admin() OR public.can_manage_finance())
  WITH CHECK (public.is_strict_admin() OR public.can_manage_finance());
