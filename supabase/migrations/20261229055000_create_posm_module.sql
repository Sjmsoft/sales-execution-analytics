-- ============================================================================
-- Migration: Point of Sales Materials (POSM) Module
-- Accessible strictly to Admin, National Sales Manager (NSM), and
-- Trade Marketing Manager (TMM).
--
-- Features:
-- 1. Separate storage locations list (public.posm_storage_locations)
-- 2. POSM catalog items with unit cost & reorder level (public.posm_items)
-- 3. Real-time stock balance per item + storage location (public.posm_stock)
-- 4. Full auditable movements ledger (public.posm_movements) capturing:
--    - how it was sent (dispatch_method, waybill_or_tracking_no, recipient)
--    - where it was sent (location / outlet / region / staff / label)
--    - which promotion (promotion_name — free-text w/ autocomplete)
--    - unit cost & total campaign value snapshot
-- 5. Atomic Postgres RPCs preventing negative stock & drift.
-- Safe to run multiple times (idempotent).
-- ============================================================================

-- 1. Strict RLS Helper: Administrator, NSM, and TMM only
CREATE OR REPLACE FUNCTION public.can_manage_posm()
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
          'trade_marketing_manager',
          'tmm',
          'a0000000-0000-4000-8000-000000000001',
          'a0000000-0000-4000-8000-000000000003',
          'a0000000-0000-4000-8000-000000000008'
        )
        OR lower(COALESCE(ur.name, '')) LIKE '%trade marketing%'
        OR lower(COALESCE(ur.name, '')) LIKE '%national sales%'
        OR s.role IN (1, 3)
      )
  );
$$;

REVOKE ALL ON FUNCTION public.can_manage_posm() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_posm() TO authenticated;

-- 2. Separate POSM Storage Locations (independent of product warehouses)
CREATE TABLE IF NOT EXISTS public.posm_storage_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  name text NOT NULL,
  location_type text NOT NULL DEFAULT 'store' CHECK (location_type IN ('central_store', 'regional_hub', 'promo_van', 'tmm_store', 'store', 'other')),
  region_name text,
  address text,
  contact_name text,
  contact_phone text,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.posm_storage_locations (id, code, name, location_type, region_name, address, is_active)
VALUES
  ('d0000000-0000-4000-8000-000000000001', 'POSM-HQ', 'Head Office POSM Store', 'central_store', 'National', 'Central Marketing Store, Lagos', true),
  ('d0000000-0000-4000-8000-000000000002', 'POSM-TMM', 'TMM Promo Store', 'tmm_store', 'Lagos Mainland', 'Trade Marketing Office Store', true),
  ('d0000000-0000-4000-8000-000000000003', 'POSM-PH', 'Port Harcourt Promo Hub', 'regional_hub', 'Portharcourt - South', 'Port Harcourt Field Hub, Rivers', true),
  ('d0000000-0000-4000-8000-000000000004', 'POSM-ABJ', 'Abuja Promo Hub', 'regional_hub', 'Abuja - North', 'Abuja Field Hub, FCT', true)
ON CONFLICT (code) DO NOTHING;

-- 3. POSM Catalog Items
CREATE TABLE IF NOT EXISTS public.posm_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku text UNIQUE NOT NULL,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'Display',
  unit text NOT NULL DEFAULT 'pcs',
  unit_cost numeric(14,2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  reorder_level integer NOT NULL DEFAULT 10 CHECK (reorder_level >= 0),
  description text,
  is_active boolean NOT NULL DEFAULT true,
  created_by_id text,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Current Stock Balances per Item + Separate Storage Location
CREATE TABLE IF NOT EXISTS public.posm_stock (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL REFERENCES public.posm_items(id) ON DELETE CASCADE,
  location_id uuid NOT NULL REFERENCES public.posm_storage_locations(id) ON DELETE RESTRICT,
  quantity_on_hand integer NOT NULL DEFAULT 0 CHECK (quantity_on_hand >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (item_id, location_id)
);

-- 5. POSM Movements Ledger (Receipts, Transfers, Dispatches, Returns, Adjustments)
CREATE TABLE IF NOT EXISTS public.posm_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_no text UNIQUE NOT NULL,
  movement_type text NOT NULL CHECK (movement_type IN ('receipt', 'transfer', 'dispatch', 'return', 'adjustment')),
  status text NOT NULL DEFAULT 'delivered' CHECK (status IN ('dispatched', 'in_transit', 'delivered', 'returned', 'completed')),
  item_id uuid NOT NULL REFERENCES public.posm_items(id) ON DELETE RESTRICT,
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_cost numeric(14,2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  total_value numeric(16,2) NOT NULL DEFAULT 0 CHECK (total_value >= 0),
  from_location_id uuid REFERENCES public.posm_storage_locations(id) ON DELETE SET NULL,
  to_type text CHECK (to_type IN ('location', 'outlet', 'region', 'staff', 'other')),
  to_location_id uuid REFERENCES public.posm_storage_locations(id) ON DELETE SET NULL,
  to_outlet_id text,
  to_region text,
  to_staff_id text,
  to_label text,
  dispatch_method text,
  waybill_or_tracking_no text,
  recipient_name text,
  recipient_phone text,
  promotion_name text,
  notes text,
  created_by_id text,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_posm_stock_item ON public.posm_stock(item_id);
CREATE INDEX IF NOT EXISTS idx_posm_stock_location ON public.posm_stock(location_id);
CREATE INDEX IF NOT EXISTS idx_posm_movements_created ON public.posm_movements(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_posm_movements_promotion ON public.posm_movements(promotion_name);
CREATE INDEX IF NOT EXISTS idx_posm_movements_item ON public.posm_movements(item_id);

-- 6. Enable RLS & Strict Policies
ALTER TABLE public.posm_storage_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.posm_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.posm_stock ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.posm_movements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS posm_storage_locations_manage ON public.posm_storage_locations;
CREATE POLICY posm_storage_locations_manage ON public.posm_storage_locations
  FOR ALL TO authenticated
  USING (public.can_manage_posm())
  WITH CHECK (public.can_manage_posm());

DROP POLICY IF EXISTS posm_items_manage ON public.posm_items;
CREATE POLICY posm_items_manage ON public.posm_items
  FOR ALL TO authenticated
  USING (public.can_manage_posm())
  WITH CHECK (public.can_manage_posm());

DROP POLICY IF EXISTS posm_stock_manage ON public.posm_stock;
CREATE POLICY posm_stock_manage ON public.posm_stock
  FOR ALL TO authenticated
  USING (public.can_manage_posm())
  WITH CHECK (public.can_manage_posm());

DROP POLICY IF EXISTS posm_movements_manage ON public.posm_movements;
CREATE POLICY posm_movements_manage ON public.posm_movements
  FOR ALL TO authenticated
  USING (public.can_manage_posm())
  WITH CHECK (public.can_manage_posm());

-- 7. Internal row lock helper
CREATE OR REPLACE FUNCTION public._posm_lock_stock_row(
  p_item_id uuid,
  p_location_id uuid
)
RETURNS public.posm_stock
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.posm_stock;
BEGIN
  INSERT INTO public.posm_stock (item_id, location_id, quantity_on_hand)
  VALUES (p_item_id, p_location_id, 0)
  ON CONFLICT (item_id, location_id) DO NOTHING;

  SELECT *
    INTO v_row
    FROM public.posm_stock
   WHERE item_id = p_item_id
     AND location_id = p_location_id
   FOR UPDATE;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public._posm_lock_stock_row(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- 8. Atomic RPC: Receive POSM into a Storage Location
CREATE OR REPLACE FUNCTION public.posm_receive_stock(
  p_item_id uuid,
  p_location_id uuid,
  p_quantity integer,
  p_unit_cost numeric DEFAULT NULL,
  p_reference_no text DEFAULT NULL,
  p_promotion_name text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_actor_id text DEFAULT NULL,
  p_actor_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item public.posm_items;
  v_stock public.posm_stock;
  v_cost numeric;
  v_ref text;
  v_mv_id uuid := gen_random_uuid();
BEGIN
  IF NOT public.can_manage_posm() THEN
    RAISE EXCEPTION 'Unauthorized: only Admin, NSM, or TMM can manage POSM.' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(p_quantity, 0) <= 0 THEN
    RAISE EXCEPTION 'Quantity must be greater than zero.';
  END IF;

  SELECT * INTO v_item FROM public.posm_items WHERE id = p_item_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'POSM item not found.';
  END IF;

  v_cost := CASE WHEN COALESCE(p_unit_cost, -1) >= 0 THEN p_unit_cost ELSE v_item.unit_cost END;
  v_stock := public._posm_lock_stock_row(p_item_id, p_location_id);

  UPDATE public.posm_stock
     SET quantity_on_hand = v_stock.quantity_on_hand + p_quantity,
         updated_at = now()
   WHERE id = v_stock.id;

  IF COALESCE(p_unit_cost, -1) >= 0 THEN
    UPDATE public.posm_items
       SET unit_cost = p_unit_cost,
           updated_at = now()
     WHERE id = p_item_id;
  END IF;

  v_ref := COALESCE(NULLIF(trim(COALESCE(p_reference_no, '')), ''), 'POSM-RCV-' || to_char(now(), 'YYYYMMDDHH24MISS') || '-' || substr(v_mv_id::text, 1, 4));

  INSERT INTO public.posm_movements (
    id, reference_no, movement_type, status, item_id, quantity,
    unit_cost, total_value, to_type, to_location_id, promotion_name,
    notes, created_by_id, created_by_name
  ) VALUES (
    v_mv_id, v_ref, 'receipt', 'completed', p_item_id, p_quantity,
    v_cost, ROUND(p_quantity * v_cost, 2), 'location', p_location_id,
    NULLIF(trim(COALESCE(p_promotion_name, '')), ''),
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    p_actor_id, COALESCE(NULLIF(trim(COALESCE(p_actor_name, '')), ''), 'Trade Marketing')
  );

  RETURN jsonb_build_object('movement_id', v_mv_id, 'reference_no', v_ref, 'quantity_on_hand', v_stock.quantity_on_hand + p_quantity);
END;
$$;

REVOKE ALL ON FUNCTION public.posm_receive_stock(uuid, uuid, integer, numeric, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.posm_receive_stock(uuid, uuid, integer, numeric, text, text, text, text, text) TO authenticated;

-- 9. Atomic RPC: Dispatch POSM to Outlet / Region / Staff / Other
CREATE OR REPLACE FUNCTION public.posm_dispatch_material(
  p_item_id uuid,
  p_from_location_id uuid,
  p_quantity integer,
  p_to_type text,
  p_to_label text,
  p_to_outlet_id text DEFAULT NULL,
  p_to_region text DEFAULT NULL,
  p_to_staff_id text DEFAULT NULL,
  p_dispatch_method text DEFAULT NULL,
  p_waybill_no text DEFAULT NULL,
  p_recipient_name text DEFAULT NULL,
  p_recipient_phone text DEFAULT NULL,
  p_promotion_name text DEFAULT NULL,
  p_status text DEFAULT 'dispatched',
  p_notes text DEFAULT NULL,
  p_actor_id text DEFAULT NULL,
  p_actor_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item public.posm_items;
  v_stock public.posm_stock;
  v_ref text;
  v_mv_id uuid := gen_random_uuid();
  v_status text;
BEGIN
  IF NOT public.can_manage_posm() THEN
    RAISE EXCEPTION 'Unauthorized: only Admin, NSM, or TMM can dispatch POSM.' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(p_quantity, 0) <= 0 THEN
    RAISE EXCEPTION 'Dispatch quantity must be greater than zero.';
  END IF;

  SELECT * INTO v_item FROM public.posm_items WHERE id = p_item_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'POSM item not found.';
  END IF;

  v_stock := public._posm_lock_stock_row(p_item_id, p_from_location_id);
  IF v_stock.quantity_on_hand < p_quantity THEN
    RAISE EXCEPTION 'Insufficient stock at selected storage location (% available, % requested).', v_stock.quantity_on_hand, p_quantity;
  END IF;

  UPDATE public.posm_stock
     SET quantity_on_hand = v_stock.quantity_on_hand - p_quantity,
         updated_at = now()
   WHERE id = v_stock.id;

  v_status := CASE WHEN p_status IN ('dispatched', 'in_transit', 'delivered', 'returned', 'completed') THEN p_status ELSE 'dispatched' END;
  v_ref := 'POSM-DSP-' || to_char(now(), 'YYYYMMDDHH24MISS') || '-' || substr(v_mv_id::text, 1, 4);

  INSERT INTO public.posm_movements (
    id, reference_no, movement_type, status, item_id, quantity,
    unit_cost, total_value, from_location_id, to_type, to_outlet_id,
    to_region, to_staff_id, to_label, dispatch_method, waybill_or_tracking_no,
    recipient_name, recipient_phone, promotion_name, notes,
    created_by_id, created_by_name
  ) VALUES (
    v_mv_id, v_ref, 'dispatch', v_status, p_item_id, p_quantity,
    v_item.unit_cost, ROUND(p_quantity * v_item.unit_cost, 2),
    p_from_location_id, COALESCE(p_to_type, 'other'),
    NULLIF(trim(COALESCE(p_to_outlet_id, '')), ''),
    NULLIF(trim(COALESCE(p_to_region, '')), ''),
    NULLIF(trim(COALESCE(p_to_staff_id, '')), ''),
    NULLIF(trim(COALESCE(p_to_label, '')), ''),
    NULLIF(trim(COALESCE(p_dispatch_method, '')), ''),
    NULLIF(trim(COALESCE(p_waybill_no, '')), ''),
    NULLIF(trim(COALESCE(p_recipient_name, '')), ''),
    NULLIF(trim(COALESCE(p_recipient_phone, '')), ''),
    NULLIF(trim(COALESCE(p_promotion_name, '')), ''),
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    p_actor_id, COALESCE(NULLIF(trim(COALESCE(p_actor_name, '')), ''), 'Trade Marketing')
  );

  RETURN jsonb_build_object(
    'movement_id', v_mv_id,
    'reference_no', v_ref,
    'quantity_left', v_stock.quantity_on_hand - p_quantity,
    'total_value', ROUND(p_quantity * v_item.unit_cost, 2)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.posm_dispatch_material(uuid, uuid, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.posm_dispatch_material(uuid, uuid, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, text) TO authenticated;

-- 10. Atomic RPC: Transfer POSM Between Two Storage Locations
CREATE OR REPLACE FUNCTION public.posm_transfer_stock(
  p_item_id uuid,
  p_from_location_id uuid,
  p_to_location_id uuid,
  p_quantity integer,
  p_dispatch_method text DEFAULT NULL,
  p_waybill_no text DEFAULT NULL,
  p_promotion_name text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_actor_id text DEFAULT NULL,
  p_actor_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item public.posm_items;
  v_src public.posm_stock;
  v_dst public.posm_stock;
  v_ref text;
  v_mv_id uuid := gen_random_uuid();
  v_dst_name text;
BEGIN
  IF NOT public.can_manage_posm() THEN
    RAISE EXCEPTION 'Unauthorized: only Admin, NSM, or TMM can transfer POSM.' USING ERRCODE = '42501';
  END IF;
  IF p_from_location_id = p_to_location_id THEN
    RAISE EXCEPTION 'Source and destination storage locations must be different.';
  END IF;
  IF COALESCE(p_quantity, 0) <= 0 THEN
    RAISE EXCEPTION 'Transfer quantity must be greater than zero.';
  END IF;

  SELECT * INTO v_item FROM public.posm_items WHERE id = p_item_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'POSM item not found.';
  END IF;

  SELECT name INTO v_dst_name FROM public.posm_storage_locations WHERE id = p_to_location_id;

  v_src := public._posm_lock_stock_row(p_item_id, p_from_location_id);
  IF v_src.quantity_on_hand < p_quantity THEN
    RAISE EXCEPTION 'Insufficient stock at source location (% available, % requested).', v_src.quantity_on_hand, p_quantity;
  END IF;
  v_dst := public._posm_lock_stock_row(p_item_id, p_to_location_id);

  UPDATE public.posm_stock
     SET quantity_on_hand = v_src.quantity_on_hand - p_quantity,
         updated_at = now()
   WHERE id = v_src.id;

  UPDATE public.posm_stock
     SET quantity_on_hand = v_dst.quantity_on_hand + p_quantity,
         updated_at = now()
   WHERE id = v_dst.id;

  v_ref := 'POSM-TRF-' || to_char(now(), 'YYYYMMDDHH24MISS') || '-' || substr(v_mv_id::text, 1, 4);

  INSERT INTO public.posm_movements (
    id, reference_no, movement_type, status, item_id, quantity,
    unit_cost, total_value, from_location_id, to_type, to_location_id, to_label,
    dispatch_method, waybill_or_tracking_no, promotion_name, notes,
    created_by_id, created_by_name
  ) VALUES (
    v_mv_id, v_ref, 'transfer', 'delivered', p_item_id, p_quantity,
    v_item.unit_cost, ROUND(p_quantity * v_item.unit_cost, 2),
    p_from_location_id, 'location', p_to_location_id, v_dst_name,
    NULLIF(trim(COALESCE(p_dispatch_method, '')), ''),
    NULLIF(trim(COALESCE(p_waybill_no, '')), ''),
    NULLIF(trim(COALESCE(p_promotion_name, '')), ''),
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    p_actor_id, COALESCE(NULLIF(trim(COALESCE(p_actor_name, '')), ''), 'Trade Marketing')
  );

  RETURN jsonb_build_object(
    'movement_id', v_mv_id,
    'reference_no', v_ref,
    'source_quantity_left', v_src.quantity_on_hand - p_quantity,
    'dest_quantity_on_hand', v_dst.quantity_on_hand + p_quantity
  );
END;
$$;

REVOKE ALL ON FUNCTION public.posm_transfer_stock(uuid, uuid, uuid, integer, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.posm_transfer_stock(uuid, uuid, uuid, integer, text, text, text, text, text, text) TO authenticated;
