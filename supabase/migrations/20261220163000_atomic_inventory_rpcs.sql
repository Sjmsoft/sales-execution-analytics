-- ============================================================================
-- Migration: Atomic Inventory RPC Functions (ACID + Concurrency Safe)
-- Wraps stock balance updates + ledger inserts in single DB transactions,
-- prevents double-confirmation on transfers, logs transit shortages, and
-- adds dispose_damaged mode.
-- Restricted strictly to Admin & NSM via public.can_manage_inventory().
-- Safe to run multiple times (idempotent).
-- ============================================================================

-- Helper: make sure stock row exists and lock it for update
CREATE OR REPLACE FUNCTION public._inv_lock_stock_row(
  p_warehouse_id uuid,
  p_product_id text,
  p_product_name text,
  p_bpc integer
)
RETURNS public.inventory_stock
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.inventory_stock;
BEGIN
  INSERT INTO public.inventory_stock (
    warehouse_id, product_id, product_name, bottles_per_case
  )
  VALUES (
    p_warehouse_id, p_product_id, p_product_name, GREATEST(1, COALESCE(p_bpc, 12))
  )
  ON CONFLICT (warehouse_id, product_id) DO NOTHING;

  SELECT *
    INTO v_row
    FROM public.inventory_stock
   WHERE warehouse_id = p_warehouse_id
     AND product_id = p_product_id
   FOR UPDATE;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public._inv_lock_stock_row(uuid, text, text, integer) FROM PUBLIC, anon, authenticated;

-- 1. Atomic Goods Receipt (GRN)
CREATE OR REPLACE FUNCTION public.inv_receive_grn(
  p_warehouse_id uuid,
  p_product_id text,
  p_product_name text,
  p_bpc integer,
  p_qty_bottles integer,
  p_unit_cost numeric,
  p_reference_no text,
  p_batch_number text DEFAULT NULL,
  p_expiry_date date DEFAULT NULL,
  p_reason text DEFAULT NULL,
  p_actor_id text DEFAULT NULL,
  p_actor_name text DEFAULT 'Administrator'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_stock public.inventory_stock;
  v_new_qty integer;
  v_incoming_cost numeric;
  v_wac numeric;
  v_mv_id uuid := gen_random_uuid();
BEGIN
  IF NOT (public.is_strict_admin() OR public.can_manage_inventory()) THEN
    RAISE EXCEPTION 'Unauthorized: only Admin or NSM can manage inventory.' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(p_qty_bottles, 0) <= 0 THEN
    RAISE EXCEPTION 'Quantity must be greater than zero.';
  END IF;

  v_stock := public._inv_lock_stock_row(p_warehouse_id, p_product_id, p_product_name, p_bpc);
  v_new_qty := v_stock.on_hand_bottles + p_qty_bottles;
  v_incoming_cost := CASE WHEN COALESCE(p_unit_cost, 0) > 0 THEN p_unit_cost ELSE v_stock.avg_unit_cost END;
  v_wac := CASE
    WHEN v_new_qty > 0 THEN ROUND(((v_stock.on_hand_bottles * v_stock.avg_unit_cost) + (p_qty_bottles * v_incoming_cost)) / v_new_qty, 2)
    ELSE ROUND(v_incoming_cost, 2)
  END;

  UPDATE public.inventory_stock
     SET product_name = p_product_name,
         bottles_per_case = GREATEST(1, COALESCE(p_bpc, v_stock.bottles_per_case)),
         on_hand_bottles = v_new_qty,
         avg_unit_cost = v_wac,
         updated_at = now()
   WHERE id = v_stock.id;

  INSERT INTO public.stock_movements (
    id, reference_no, movement_type, status, destination_warehouse_id,
    product_id, product_name, quantity_bottles, bottles_per_case,
    unit_cost, batch_number, expiry_date, reason, created_by_id, created_by_name
  ) VALUES (
    v_mv_id, p_reference_no, 'receipt', 'completed', p_warehouse_id,
    p_product_id, p_product_name, p_qty_bottles, GREATEST(1, COALESCE(p_bpc, 12)),
    COALESCE(p_unit_cost, 0), NULLIF(trim(COALESCE(p_batch_number, '')), ''), p_expiry_date,
    COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), 'Supplier goods receipt into warehouse'),
    p_actor_id, p_actor_name
  );

  RETURN jsonb_build_object('movement_id', v_mv_id, 'on_hand_bottles', v_new_qty, 'avg_unit_cost', v_wac);
END;
$$;

REVOKE ALL ON FUNCTION public.inv_receive_grn(uuid, text, text, integer, integer, numeric, text, text, date, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inv_receive_grn(uuid, text, text, integer, integer, numeric, text, text, date, text, text, text) TO authenticated;

-- 2. Atomic Warehouse Transfer Dispatch (sets in_transit)
CREATE OR REPLACE FUNCTION public.inv_dispatch_transfer(
  p_source_warehouse_id uuid,
  p_dest_warehouse_id uuid,
  p_product_id text,
  p_product_name text,
  p_bpc integer,
  p_qty_bottles integer,
  p_reference_no text,
  p_reason text DEFAULT NULL,
  p_actor_id text DEFAULT NULL,
  p_actor_name text DEFAULT 'Administrator'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_stock public.inventory_stock;
  v_avail integer;
  v_mv_id uuid := gen_random_uuid();
BEGIN
  IF NOT (public.is_strict_admin() OR public.can_manage_inventory()) THEN
    RAISE EXCEPTION 'Unauthorized: only Admin or NSM can manage inventory.' USING ERRCODE = '42501';
  END IF;
  IF p_source_warehouse_id = p_dest_warehouse_id THEN
    RAISE EXCEPTION 'Source and destination warehouses must be different.';
  END IF;
  IF COALESCE(p_qty_bottles, 0) <= 0 THEN
    RAISE EXCEPTION 'Quantity must be greater than zero.';
  END IF;

  v_stock := public._inv_lock_stock_row(p_source_warehouse_id, p_product_id, p_product_name, p_bpc);
  v_avail := v_stock.on_hand_bottles - v_stock.reserved_bottles - v_stock.damaged_bottles;
  IF p_qty_bottles > v_avail THEN
    RAISE EXCEPTION 'Insufficient available stock (% bottles available).', GREATEST(0, v_avail);
  END IF;

  UPDATE public.inventory_stock
     SET on_hand_bottles = v_stock.on_hand_bottles - p_qty_bottles,
         updated_at = now()
   WHERE id = v_stock.id;

  INSERT INTO public.stock_movements (
    id, reference_no, movement_type, status, source_warehouse_id, destination_warehouse_id,
    product_id, product_name, quantity_bottles, bottles_per_case,
    unit_cost, reason, created_by_id, created_by_name
  ) VALUES (
    v_mv_id, p_reference_no, 'transfer_out', 'in_transit', p_source_warehouse_id, p_dest_warehouse_id,
    p_product_id, p_product_name, -p_qty_bottles, GREATEST(1, COALESCE(p_bpc, 12)),
    v_stock.avg_unit_cost,
    COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), 'Inter-warehouse transfer dispatched'),
    p_actor_id, p_actor_name
  );

  RETURN jsonb_build_object('movement_id', v_mv_id, 'remaining_bottles', v_stock.on_hand_bottles - p_qty_bottles);
END;
$$;

REVOKE ALL ON FUNCTION public.inv_dispatch_transfer(uuid, uuid, text, text, integer, integer, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inv_dispatch_transfer(uuid, uuid, text, text, integer, integer, text, text, text, text) TO authenticated;

-- 3. Atomic Confirm Transfer Receipt (prevents double-confirmation + logs shortage variance)
CREATE OR REPLACE FUNCTION public.inv_confirm_transfer_receipt(
  p_movement_id uuid,
  p_received_bottles integer,
  p_damaged_bottles integer DEFAULT 0,
  p_note text DEFAULT NULL,
  p_actor_id text DEFAULT NULL,
  p_actor_name text DEFAULT 'Administrator'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mv public.stock_movements;
  v_dest public.inventory_stock;
  v_dispatched integer;
  v_good integer := GREATEST(0, COALESCE(p_received_bottles, 0));
  v_dmg integer := GREATEST(0, COALESCE(p_damaged_bottles, 0));
  v_shortage integer;
  v_total_added integer;
  v_new_qty integer;
  v_wac numeric;
BEGIN
  IF NOT (public.is_strict_admin() OR public.can_manage_inventory()) THEN
    RAISE EXCEPTION 'Unauthorized: only Admin or NSM can manage inventory.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_mv
    FROM public.stock_movements
   WHERE id = p_movement_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transfer movement not found.';
  END IF;
  IF v_mv.status <> 'in_transit' THEN
    RAISE EXCEPTION 'This transfer has already been confirmed or cancelled.';
  END IF;
  IF v_mv.destination_warehouse_id IS NULL THEN
    RAISE EXCEPTION 'Transfer has no destination warehouse.';
  END IF;

  v_dispatched := ABS(v_mv.quantity_bottles);
  v_total_added := v_good + v_dmg;
  v_shortage := GREATEST(0, v_dispatched - v_total_added);

  v_dest := public._inv_lock_stock_row(
    v_mv.destination_warehouse_id, v_mv.product_id, v_mv.product_name, v_mv.bottles_per_case
  );
  v_new_qty := v_dest.on_hand_bottles + v_total_added;
  v_wac := CASE
    WHEN v_new_qty > 0 THEN ROUND(((v_dest.on_hand_bottles * v_dest.avg_unit_cost) + (v_total_added * COALESCE(NULLIF(v_mv.unit_cost, 0), v_dest.avg_unit_cost))) / v_new_qty, 2)
    ELSE v_dest.avg_unit_cost
  END;

  UPDATE public.inventory_stock
     SET on_hand_bottles = v_new_qty,
         damaged_bottles = v_dest.damaged_bottles + v_dmg,
         avg_unit_cost = v_wac,
         updated_at = now()
   WHERE id = v_dest.id;

  UPDATE public.stock_movements
     SET status = 'completed'
   WHERE id = v_mv.id;

  INSERT INTO public.stock_movements (
    reference_no, movement_type, status, source_warehouse_id, destination_warehouse_id,
    product_id, product_name, quantity_bottles, bottles_per_case, unit_cost,
    reason, created_by_id, created_by_name
  ) VALUES (
    v_mv.reference_no, 'transfer_in', 'completed', v_mv.source_warehouse_id, v_mv.destination_warehouse_id,
    v_mv.product_id, v_mv.product_name, v_good, v_mv.bottles_per_case, v_mv.unit_cost,
    COALESCE(
      NULLIF(trim(COALESCE(p_note, '')), ''),
      CASE WHEN v_dmg > 0 THEN format('Transfer received (%s btl damaged in transit)', v_dmg)
           ELSE 'Transfer confirmed received' END
    ),
    p_actor_id, p_actor_name
  );

  -- Auto-log transit shortage variance if dispatched > (good + damaged)
  IF v_shortage > 0 THEN
    INSERT INTO public.stock_movements (
      reference_no, movement_type, status, source_warehouse_id, destination_warehouse_id,
      product_id, product_name, quantity_bottles, bottles_per_case, unit_cost,
      reason, created_by_id, created_by_name
    ) VALUES (
      v_mv.reference_no, 'stocktake_variance', 'completed', v_mv.source_warehouse_id, v_mv.destination_warehouse_id,
      v_mv.product_id, v_mv.product_name, -v_shortage, v_mv.bottles_per_case, v_mv.unit_cost,
      format('Transit shortage on %s (dispatched %s, received %s good, %s damaged)', v_mv.reference_no, v_dispatched, v_good, v_dmg),
      p_actor_id, p_actor_name
    );
  END IF;

  RETURN jsonb_build_object(
    'received_bottles', v_good,
    'damaged_bottles', v_dmg,
    'shortage_bottles', v_shortage
  );
END;
$$;

REVOKE ALL ON FUNCTION public.inv_confirm_transfer_receipt(uuid, integer, integer, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inv_confirm_transfer_receipt(uuid, integer, integer, text, text, text) TO authenticated;

-- 4. Atomic Outlet Order Dispatch (MT direct or Regional)
CREATE OR REPLACE FUNCTION public.inv_dispatch_outlet_order(
  p_source_warehouse_id uuid,
  p_outlet_id text,
  p_outlet_name text,
  p_is_direct_mt boolean,
  p_product_id text,
  p_product_name text,
  p_bpc integer,
  p_qty_bottles integer,
  p_reference_no text,
  p_reason text DEFAULT NULL,
  p_actor_id text DEFAULT NULL,
  p_actor_name text DEFAULT 'Administrator'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_stock public.inventory_stock;
  v_avail integer;
  v_mv_id uuid := gen_random_uuid();
BEGIN
  IF NOT (public.is_strict_admin() OR public.can_manage_inventory()) THEN
    RAISE EXCEPTION 'Unauthorized: only Admin or NSM can manage inventory.' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(p_qty_bottles, 0) <= 0 THEN
    RAISE EXCEPTION 'Quantity must be greater than zero.';
  END IF;

  v_stock := public._inv_lock_stock_row(p_source_warehouse_id, p_product_id, p_product_name, p_bpc);
  v_avail := v_stock.on_hand_bottles - v_stock.reserved_bottles - v_stock.damaged_bottles;
  IF p_qty_bottles > v_avail THEN
    RAISE EXCEPTION 'Insufficient available stock (% bottles available).', GREATEST(0, v_avail);
  END IF;

  UPDATE public.inventory_stock
     SET on_hand_bottles = v_stock.on_hand_bottles - p_qty_bottles,
         updated_at = now()
   WHERE id = v_stock.id;

  INSERT INTO public.stock_movements (
    id, reference_no, movement_type, status, source_warehouse_id,
    outlet_id, outlet_name, product_id, product_name,
    quantity_bottles, bottles_per_case, unit_cost, reason,
    created_by_id, created_by_name
  ) VALUES (
    v_mv_id, p_reference_no,
    CASE WHEN COALESCE(p_is_direct_mt, false) THEN 'mt_direct_order' ELSE 'regional_dispatch' END,
    'completed', p_source_warehouse_id, p_outlet_id, p_outlet_name,
    p_product_id, p_product_name, -p_qty_bottles, GREATEST(1, COALESCE(p_bpc, 12)),
    v_stock.avg_unit_cost,
    COALESCE(
      NULLIF(trim(COALESCE(p_reason, '')), ''),
      CASE WHEN COALESCE(p_is_direct_mt, false)
           THEN 'Modern Trade direct order from Main Warehouse'
           ELSE 'Regional warehouse dispatch to outlet' END
    ),
    p_actor_id, p_actor_name
  );

  RETURN jsonb_build_object('movement_id', v_mv_id, 'remaining_bottles', v_stock.on_hand_bottles - p_qty_bottles);
END;
$$;

REVOKE ALL ON FUNCTION public.inv_dispatch_outlet_order(uuid, text, text, boolean, text, text, integer, integer, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inv_dispatch_outlet_order(uuid, text, text, boolean, text, text, integer, integer, text, text, text, text) TO authenticated;

-- 5. Atomic Stocktake / Damage / Manual Adjustment / Dispose Damaged
CREATE OR REPLACE FUNCTION public.inv_record_adjustment(
  p_warehouse_id uuid,
  p_product_id text,
  p_product_name text,
  p_bpc integer,
  p_mode text, -- 'stocktake' | 'damage' | 'adjustment' | 'dispose_damaged'
  p_qty_bottles integer,
  p_reference_no text,
  p_reason text,
  p_actor_id text DEFAULT NULL,
  p_actor_name text DEFAULT 'Administrator'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_stock public.inventory_stock;
  v_variance integer := 0;
  v_new_on_hand integer;
  v_new_damaged integer;
  v_mv_type text;
  v_qty integer;
BEGIN
  IF NOT (public.is_strict_admin() OR public.can_manage_inventory()) THEN
    RAISE EXCEPTION 'Unauthorized: only Admin or NSM can manage inventory.' USING ERRCODE = '42501';
  END IF;
  IF trim(COALESCE(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'A reason is required for stock adjustments.';
  END IF;

  v_stock := public._inv_lock_stock_row(p_warehouse_id, p_product_id, p_product_name, p_bpc);
  v_new_on_hand := v_stock.on_hand_bottles;
  v_new_damaged := v_stock.damaged_bottles;

  IF p_mode = 'stocktake' THEN
    v_qty := GREATEST(0, COALESCE(p_qty_bottles, 0));
    v_variance := v_qty - v_stock.on_hand_bottles;
    v_new_on_hand := v_qty;
    v_mv_type := 'stocktake_variance';
  ELSIF p_mode = 'damage' THEN
    v_qty := GREATEST(1, COALESCE(p_qty_bottles, 0));
    v_variance := -v_qty;
    v_new_damaged := v_stock.damaged_bottles + v_qty;
    v_mv_type := 'damage_writeoff';
  ELSIF p_mode = 'dispose_damaged' THEN
    v_qty := GREATEST(1, LEAST(v_stock.damaged_bottles, COALESCE(p_qty_bottles, 0)));
    IF v_stock.damaged_bottles <= 0 THEN
      RAISE EXCEPTION 'No damaged stock available to dispose.';
    END IF;
    v_variance := -v_qty;
    v_new_damaged := GREATEST(0, v_stock.damaged_bottles - v_qty);
    v_new_on_hand := GREATEST(0, v_stock.on_hand_bottles - v_qty);
    v_mv_type := 'damage_writeoff';
  ELSE
    v_variance := COALESCE(p_qty_bottles, 0);
    v_new_on_hand := GREATEST(0, v_stock.on_hand_bottles + v_variance);
    v_mv_type := 'adjustment';
  END IF;

  UPDATE public.inventory_stock
     SET on_hand_bottles = v_new_on_hand,
         damaged_bottles = v_new_damaged,
         updated_at = now()
   WHERE id = v_stock.id;

  INSERT INTO public.stock_movements (
    reference_no, movement_type, status, source_warehouse_id,
    product_id, product_name, quantity_bottles, bottles_per_case,
    unit_cost, reason, created_by_id, created_by_name
  ) VALUES (
    p_reference_no, v_mv_type, 'completed', p_warehouse_id,
    p_product_id, p_product_name, v_variance, GREATEST(1, COALESCE(p_bpc, 12)),
    v_stock.avg_unit_cost, trim(p_reason), p_actor_id, p_actor_name
  );

  RETURN jsonb_build_object(
    'variance_bottles', v_variance,
    'on_hand_bottles', v_new_on_hand,
    'damaged_bottles', v_new_damaged
  );
END;
$$;

REVOKE ALL ON FUNCTION public.inv_record_adjustment(uuid, text, text, integer, text, integer, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inv_record_adjustment(uuid, text, text, integer, text, integer, text, text, text, text) TO authenticated;
