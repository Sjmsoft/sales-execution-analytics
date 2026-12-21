-- ============================================================================
-- Migration: Expand Warehouses Profile Details
-- Adds contact, phone, email, location, capacity, hours, lead time, and notes
-- to public.warehouses so Admin & NSM can manage full hub records.
-- Safe to run multiple times (idempotent).
-- ============================================================================

ALTER TABLE public.warehouses
  ADD COLUMN IF NOT EXISTS contact_phone text,
  ADD COLUMN IF NOT EXISTS contact_email text,
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS state text,
  ADD COLUMN IF NOT EXISTS storage_capacity_cases integer,
  ADD COLUMN IF NOT EXISTS operating_hours text,
  ADD COLUMN IF NOT EXISTS default_lead_time_days integer NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS notes text;

-- Populate sensible default state/hours for seeded warehouses where empty
UPDATE public.warehouses
SET state = COALESCE(state, 'Lagos'),
    city = COALESCE(city, 'Lagos'),
    operating_hours = COALESCE(operating_hours, 'Mon–Sat, 8:00 AM – 6:00 PM')
WHERE code = 'MAIN';

UPDATE public.warehouses
SET state = COALESCE(state, 'Rivers'),
    city = COALESCE(city, 'Port Harcourt'),
    operating_hours = COALESCE(operating_hours, 'Mon–Sat, 8:00 AM – 6:00 PM')
WHERE code = 'PH';

UPDATE public.warehouses
SET state = COALESCE(state, 'FCT'),
    city = COALESCE(city, 'Abuja'),
    operating_hours = COALESCE(operating_hours, 'Mon–Sat, 8:00 AM – 6:00 PM')
WHERE code = 'ABJ';

UPDATE public.warehouses
SET state = COALESCE(state, 'Lagos'),
    city = COALESCE(city, 'Ikeja'),
    operating_hours = COALESCE(operating_hours, 'Mon–Sat, 8:00 AM – 6:00 PM')
WHERE code = 'LM';
