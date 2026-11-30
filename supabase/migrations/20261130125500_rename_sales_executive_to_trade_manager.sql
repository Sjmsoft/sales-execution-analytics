-- =============================================================================
-- Pen Edge Limited — Rename Role "Sales Executive (SE)" -> "Trade Manager (TM)"
-- Migration: 20261130125500_rename_sales_executive_to_trade_manager.sql
-- =============================================================================

-- 1. Update public.user_roles display name & shortName (preserves stable key 'sales_executive' and UUID so all RLS & links remain 100% intact)
UPDATE public.user_roles
SET name = 'Trade Manager'
WHERE key = 'sales_executive'
   OR lower(name) = 'sales executive'
   OR id = 'a0000000-0000-4000-8000-000000000004';

DO $$
DECLARE
  v_col_type text;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_roles' AND column_name = 'shortName'
  ) THEN
    EXECUTE $q$
      UPDATE public.user_roles
      SET "shortName" = 'TM'
      WHERE key = 'sales_executive'
         OR lower(name) = 'trade manager'
         OR id = 'a0000000-0000-4000-8000-000000000004'
    $q$;
  END IF;

  SELECT data_type INTO v_col_type
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'user_roles'
    AND column_name = 'allowed_reporting_roles';

  IF v_col_type = 'ARRAY' THEN
    EXECUTE $q$
      UPDATE public.user_roles
      SET allowed_reporting_roles = array_replace(allowed_reporting_roles, 'Sales Executive', 'Trade Manager')
      WHERE allowed_reporting_roles IS NOT NULL
        AND 'Sales Executive' = ANY(allowed_reporting_roles)
    $q$;
  ELSIF v_col_type = 'jsonb' THEN
    EXECUTE $q$
      UPDATE public.user_roles
      SET allowed_reporting_roles = replace(allowed_reporting_roles::text, '"Sales Executive"', '"Trade Manager"')::jsonb
      WHERE allowed_reporting_roles IS NOT NULL
        AND allowed_reporting_roles::text LIKE '%Sales Executive%'
    $q$;
  ELSIF v_col_type = 'json' THEN
    EXECUTE $q$
      UPDATE public.user_roles
      SET allowed_reporting_roles = replace(allowed_reporting_roles::text, '"Sales Executive"', '"Trade Manager"')::json
      WHERE allowed_reporting_roles IS NOT NULL
        AND allowed_reporting_roles::text LIKE '%Sales Executive%'
    $q$;
  ELSIF v_col_type IN ('text', 'character varying') THEN
    EXECUTE $q$
      UPDATE public.user_roles
      SET allowed_reporting_roles = replace(allowed_reporting_roles, 'Sales Executive', 'Trade Manager')
      WHERE allowed_reporting_roles IS NOT NULL
        AND allowed_reporting_roles LIKE '%Sales Executive%'
    $q$;
  END IF;
END $$;

-- 2. Update any denormalized text role references in public.targets (if column exists)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'targets' AND column_name = 'staff_role'
  ) THEN
    UPDATE public.targets
    SET staff_role = 'Trade Manager'
    WHERE lower(trim(COALESCE(staff_role, ''))) IN ('sales executive', 'se', 'sales_executive');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'push_notification_logs' AND column_name = 'recipients_role'
  ) THEN
    UPDATE public.push_notification_logs
    SET recipients_role = 'Trade Manager'
    WHERE lower(trim(COALESCE(recipients_role, ''))) IN ('sales executive', 'se');
  END IF;
END $$;

-- 3. Update any denormalized staff_role text in public.sales (if column exists)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'sales' AND column_name = 'staff_role'
  ) THEN
    UPDATE public.sales
    SET staff_role = 'Trade Manager'
    WHERE lower(trim(COALESCE(staff_role, ''))) IN ('sales executive', 'se');
  END IF;
END $$;
