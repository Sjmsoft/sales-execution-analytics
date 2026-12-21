-- ============================================================================
-- Migration: Track Dispatched Order Email Notices in Supabase
-- Adds email_sent_to and email_sent_at to public.stock_movements so the
-- Email / Resend status syncs across all Admin & NSM devices.
-- Safe to run multiple times (idempotent).
-- ============================================================================

ALTER TABLE public.stock_movements
  ADD COLUMN IF NOT EXISTS email_sent_to text,
  ADD COLUMN IF NOT EXISTS email_sent_at timestamptz;
