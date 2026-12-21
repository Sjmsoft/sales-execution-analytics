-- ============================================================================
-- Migration: Professional Accounting Enhancements (VAT, PO-GRN Link, Statement Bal)
-- 1. Adds VAT (7.5%) columns to credit_notes and purchase_orders.
-- 2. Adds grn_reference to purchase_orders (prevents duplicate GRN receipt).
-- 3. Adds statement_balance & statement_date to bank_accounts for true recon.
-- 4. Adds applied_at & void_reason to credit_notes for audit trail.
-- Safe to run multiple times (idempotent).
-- ============================================================================

ALTER TABLE public.credit_notes
  ADD COLUMN IF NOT EXISTS subtotal_amount numeric(14, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS vat_amount numeric(14, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS applied_at timestamptz,
  ADD COLUMN IF NOT EXISTS void_reason text;

UPDATE public.credit_notes
SET subtotal_amount = amount
WHERE subtotal_amount = 0 AND amount > 0;

ALTER TABLE public.purchase_orders
  ADD COLUMN IF NOT EXISTS subtotal_amount numeric(14, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS vat_amount numeric(14, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS grn_reference text,
  ADD COLUMN IF NOT EXISTS received_at timestamptz;

UPDATE public.purchase_orders
SET subtotal_amount = total_amount
WHERE subtotal_amount = 0 AND total_amount > 0;

ALTER TABLE public.bank_accounts
  ADD COLUMN IF NOT EXISTS statement_balance numeric(14, 2),
  ADD COLUMN IF NOT EXISTS statement_date date;
