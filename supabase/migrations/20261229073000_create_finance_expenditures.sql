-- ============================================================================
-- Migration: Finance Expenditure Management Table
-- Stores operating & capital expenditures for the Finance & Accounts Hub.
-- Protected strictly by public.can_manage_finance() (Admin & FIN).
-- Safe to run multiple times (idempotent).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.finance_expenditures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_no text UNIQUE NOT NULL,
  expense_date date NOT NULL DEFAULT CURRENT_DATE,
  category text NOT NULL,
  description text NOT NULL,
  vendor_name text,
  payment_method text NOT NULL DEFAULT 'Bank Transfer',
  region text,
  department text,
  amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  vat_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (vat_amount >= 0),
  total_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid', 'rejected')),
  notes text,
  approved_by_name text,
  approved_at timestamptz,
  created_by_id text,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_finance_expenditures_date ON public.finance_expenditures(expense_date DESC);
CREATE INDEX IF NOT EXISTS idx_finance_expenditures_status ON public.finance_expenditures(status);
CREATE INDEX IF NOT EXISTS idx_finance_expenditures_category ON public.finance_expenditures(category);

ALTER TABLE public.finance_expenditures ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS finance_expenditures_manage ON public.finance_expenditures;
CREATE POLICY finance_expenditures_manage ON public.finance_expenditures
  FOR ALL TO authenticated
  USING (public.can_manage_finance())
  WITH CHECK (public.can_manage_finance());
