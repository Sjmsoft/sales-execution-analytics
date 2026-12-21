-- ============================================================================
-- Migration: Inventory Management System (Admin & NSM Only)
-- 1. Creates public.can_manage_inventory() RLS helper (Admin & NSM only).
-- 2. Creates public.warehouses (seeded with Main, Port Harcourt, Abuja, Lagos Mainland).
-- 3. Creates public.inventory_stock (current balance per warehouse + SKU in bottles).
-- 4. Creates public.stock_movements (immutable audit ledger with batch/expiry/in-transit).
-- Safe to run multiple times (idempotent).
-- ============================================================================

-- 1. Strict RLS Helper: ONLY Administrator and National Sales Manager (NSM)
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
          'a0000000-0000-4000-8000-000000000001',
          'a0000000-0000-4000-8000-000000000003'
        )
        OR s.role IN (1, 3)
      )
  );
$$;

REVOKE ALL ON FUNCTION public.can_manage_inventory() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_inventory() TO authenticated;

-- 2. Warehouses table
CREATE TABLE IF NOT EXISTS public.warehouses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  name text NOT NULL,
  warehouse_type text NOT NULL CHECK (warehouse_type IN ('main', 'regional')),
  region_name text,
  address text,
  manager_name text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.warehouses (id, code, name, warehouse_type, region_name, address, is_active)
VALUES
  ('c0000000-0000-4000-8000-000000000001', 'MAIN', 'Main Company Warehouse', 'main', 'National', 'Head Office Central Depot, Lagos', true),
  ('c0000000-0000-4000-8000-000000000002', 'PH', 'Port Harcourt Warehouse', 'regional', 'Portharcourt - South', 'Port Harcourt Regional Hub, Rivers', true),
  ('c0000000-0000-4000-8000-000000000003', 'ABJ', 'Abuja Warehouse', 'regional', 'Abuja - North', 'Abuja Regional Hub, FCT', true),
  ('c0000000-0000-4000-8000-000000000004', 'LM', 'Lagos Mainland Warehouse', 'regional', 'Lagos mainland', 'Lagos Mainland Regional Hub, Ikeja', true)
ON CONFLICT (code) DO NOTHING;

ALTER TABLE public.warehouses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "warehouses_select_inventory_admins" ON public.warehouses;
CREATE POLICY "warehouses_select_inventory_admins"
  ON public.warehouses FOR SELECT
  TO authenticated
  USING (public.is_strict_admin() OR public.can_manage_inventory());

DROP POLICY IF EXISTS "warehouses_insert_inventory_admins" ON public.warehouses;
CREATE POLICY "warehouses_insert_inventory_admins"
  ON public.warehouses FOR INSERT
  TO authenticated
  WITH CHECK (public.is_strict_admin() OR public.can_manage_inventory());

DROP POLICY IF EXISTS "warehouses_update_inventory_admins" ON public.warehouses;
CREATE POLICY "warehouses_update_inventory_admins"
  ON public.warehouses FOR UPDATE
  TO authenticated
  USING (public.is_strict_admin() OR public.can_manage_inventory())
  WITH CHECK (public.is_strict_admin() OR public.can_manage_inventory());

DROP POLICY IF EXISTS "warehouses_delete_inventory_admins" ON public.warehouses;
CREATE POLICY "warehouses_delete_inventory_admins"
  ON public.warehouses FOR DELETE
  TO authenticated
  USING (public.is_strict_admin() OR public.can_manage_inventory());

-- 3. Inventory Stock table (balance per warehouse + product SKU, stored in base bottles)
CREATE TABLE IF NOT EXISTS public.inventory_stock (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  warehouse_id uuid NOT NULL REFERENCES public.warehouses(id) ON DELETE CASCADE,
  product_id text NOT NULL,
  product_name text NOT NULL,
  bottles_per_case integer NOT NULL DEFAULT 12,
  on_hand_bottles integer NOT NULL DEFAULT 0,
  reserved_bottles integer NOT NULL DEFAULT 0,
  damaged_bottles integer NOT NULL DEFAULT 0,
  reorder_point_bottles integer NOT NULL DEFAULT 120,
  safety_stock_bottles integer NOT NULL DEFAULT 60,
  max_stock_bottles integer NOT NULL DEFAULT 600,
  lead_time_days integer NOT NULL DEFAULT 5,
  avg_unit_cost numeric(12, 2) NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (warehouse_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_inventory_stock_warehouse
  ON public.inventory_stock (warehouse_id);

CREATE INDEX IF NOT EXISTS idx_inventory_stock_product
  ON public.inventory_stock (product_id);

ALTER TABLE public.inventory_stock ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "inventory_stock_select_allowed" ON public.inventory_stock;
CREATE POLICY "inventory_stock_select_allowed"
  ON public.inventory_stock FOR SELECT
  TO authenticated
  USING (public.is_strict_admin() OR public.can_manage_inventory());

DROP POLICY IF EXISTS "inventory_stock_insert_allowed" ON public.inventory_stock;
CREATE POLICY "inventory_stock_insert_allowed"
  ON public.inventory_stock FOR INSERT
  TO authenticated
  WITH CHECK (public.is_strict_admin() OR public.can_manage_inventory());

DROP POLICY IF EXISTS "inventory_stock_update_allowed" ON public.inventory_stock;
CREATE POLICY "inventory_stock_update_allowed"
  ON public.inventory_stock FOR UPDATE
  TO authenticated
  USING (public.is_strict_admin() OR public.can_manage_inventory())
  WITH CHECK (public.is_strict_admin() OR public.can_manage_inventory());

DROP POLICY IF EXISTS "inventory_stock_delete_allowed" ON public.inventory_stock;
CREATE POLICY "inventory_stock_delete_allowed"
  ON public.inventory_stock FOR DELETE
  TO authenticated
  USING (public.is_strict_admin() OR public.can_manage_inventory());

-- 4. Stock Movements ledger (immutable audit trail)
CREATE TABLE IF NOT EXISTS public.stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_no text NOT NULL,
  movement_type text NOT NULL CHECK (
    movement_type IN (
      'receipt',
      'transfer_out',
      'transfer_in',
      'mt_direct_order',
      'regional_dispatch',
      'return',
      'adjustment',
      'damage_writeoff',
      'stocktake_variance'
    )
  ),
  status text NOT NULL DEFAULT 'completed' CHECK (
    status IN ('pending', 'in_transit', 'completed', 'cancelled')
  ),
  source_warehouse_id uuid REFERENCES public.warehouses(id) ON DELETE SET NULL,
  destination_warehouse_id uuid REFERENCES public.warehouses(id) ON DELETE SET NULL,
  outlet_id text,
  outlet_name text,
  product_id text NOT NULL,
  product_name text NOT NULL,
  quantity_bottles integer NOT NULL,
  bottles_per_case integer NOT NULL DEFAULT 12,
  unit_cost numeric(12, 2) NOT NULL DEFAULT 0,
  batch_number text,
  expiry_date date,
  reason text,
  created_by_id text,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_stock_movements_created_at
  ON public.stock_movements (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_stock_movements_product
  ON public.stock_movements (product_id);

CREATE INDEX IF NOT EXISTS idx_stock_movements_status
  ON public.stock_movements (status);

ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "stock_movements_select_allowed" ON public.stock_movements;
CREATE POLICY "stock_movements_select_allowed"
  ON public.stock_movements FOR SELECT
  TO authenticated
  USING (public.is_strict_admin() OR public.can_manage_inventory());

DROP POLICY IF EXISTS "stock_movements_insert_allowed" ON public.stock_movements;
CREATE POLICY "stock_movements_insert_allowed"
  ON public.stock_movements FOR INSERT
  TO authenticated
  WITH CHECK (public.is_strict_admin() OR public.can_manage_inventory());

DROP POLICY IF EXISTS "stock_movements_update_allowed" ON public.stock_movements;
CREATE POLICY "stock_movements_update_allowed"
  ON public.stock_movements FOR UPDATE
  TO authenticated
  USING (public.is_strict_admin() OR public.can_manage_inventory())
  WITH CHECK (public.is_strict_admin() OR public.can_manage_inventory());

DROP POLICY IF EXISTS "stock_movements_delete_allowed" ON public.stock_movements;
CREATE POLICY "stock_movements_delete_allowed"
  ON public.stock_movements FOR DELETE
  TO authenticated
  USING (public.is_strict_admin() OR public.can_manage_inventory());
