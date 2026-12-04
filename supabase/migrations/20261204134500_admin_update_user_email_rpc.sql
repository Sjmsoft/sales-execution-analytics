-- ============================================================================
-- Migration: Admin-Only User Email Update RPC (Syncs auth.users + auth.identities + public.staff)
-- Preserves all historical records because sales, visits, targets, messages,
-- and reporting lines are linked by unique UUID (public.staff.id / auth_user_id).
-- Safe to run multiple times (idempotent).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.admin_update_user_email(
  p_staff_id uuid,
  p_new_email text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_clean_email text := lower(trim(COALESCE(p_new_email, '')));
  v_old_email text;
  v_auth_uid uuid;
  v_conflict_staff_id uuid;
  v_conflict_auth_id uuid;
  v_auth_updated boolean := false;
BEGIN
  -- 1. Strict Administrator authorization check
  IF NOT public.is_strict_admin() THEN
    RETURN jsonb_build_object(
      'success', false,
      'message', 'Unauthorized: Only System Administrators can modify a user login email address.'
    );
  END IF;

  IF p_staff_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Staff ID is required.');
  END IF;

  IF v_clean_email = '' OR v_clean_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Please enter a valid email address.');
  END IF;

  -- 2. Locate target staff record by immutable UUID
  SELECT lower(trim(COALESCE(email, ''))), auth_user_id
  INTO v_old_email, v_auth_uid
  FROM public.staff
  WHERE id = p_staff_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Staff account not found.');
  END IF;

  -- 3. Resolve linked auth.users row (by auth_user_id first, then fallback to old email)
  IF v_auth_uid IS NULL AND v_old_email <> '' THEN
    SELECT id INTO v_auth_uid
    FROM auth.users
    WHERE lower(email) = v_old_email
    LIMIT 1;
  END IF;

  -- No-op shortcut if email is unchanged (still backfills auth_user_id if needed)
  IF v_old_email = v_clean_email THEN
    IF v_auth_uid IS NOT NULL THEN
      UPDATE public.staff
      SET auth_user_id = COALESCE(auth_user_id, v_auth_uid)
      WHERE id = p_staff_id;
    END IF;
    RETURN jsonb_build_object(
      'success', true,
      'auth_updated', false,
      'user_id', v_auth_uid,
      'message', 'Email address is unchanged.'
    );
  END IF;

  -- 4. Guard against duplicate email in public.staff
  SELECT id INTO v_conflict_staff_id
  FROM public.staff
  WHERE lower(trim(COALESCE(email, ''))) = v_clean_email
    AND id <> p_staff_id
  LIMIT 1;

  IF v_conflict_staff_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'message', 'Another staff profile is already using this email address.'
    );
  END IF;

  -- 5. Guard against duplicate email in auth.users
  SELECT id INTO v_conflict_auth_id
  FROM auth.users
  WHERE lower(email) = v_clean_email
    AND (v_auth_uid IS NULL OR id <> v_auth_uid)
  LIMIT 1;

  IF v_conflict_auth_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'message', 'Another login account is already registered with this email address.'
    );
  END IF;

  -- 6. Update Supabase Auth login email & identity metadata (keeps same auth.users.id UUID)
  IF v_auth_uid IS NOT NULL THEN
    UPDATE auth.users
    SET email = v_clean_email,
        email_confirmed_at = COALESCE(email_confirmed_at, now()),
        email_change = '',
        email_change_token_new = '',
        email_change_token_current = '',
        raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object(
          'email', v_clean_email,
          'email_verified', true
        ),
        updated_at = now()
    WHERE id = v_auth_uid;

    UPDATE auth.identities
    SET identity_data = COALESCE(identity_data, '{}'::jsonb) || jsonb_build_object(
          'email', v_clean_email,
          'email_verified', true
        ),
        updated_at = now()
    WHERE user_id = v_auth_uid
      AND provider = 'email';

    v_auth_updated := true;
  END IF;

  -- 7. Update public.staff email & ensure auth_user_id UUID link is stored
  UPDATE public.staff
  SET email = v_clean_email,
      auth_user_id = COALESCE(auth_user_id, v_auth_uid)
  WHERE id = p_staff_id;

  RETURN jsonb_build_object(
    'success', true,
    'auth_updated', v_auth_updated,
    'user_id', v_auth_uid,
    'email', v_clean_email,
    'message', CASE
      WHEN v_auth_updated THEN 'User email and login credentials updated in Supabase.'
      ELSE 'Staff email updated in Supabase (no existing auth login row was linked yet).'
    END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_user_email(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_user_email(uuid, text) TO authenticated;
