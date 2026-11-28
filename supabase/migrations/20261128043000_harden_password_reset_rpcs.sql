-- ============================================================================
-- Migration: Harden Password Reset RPCs, Scrub Reversible Hints & Support Contact
-- Date: 2026-11-28
-- ============================================================================

-- 1. Scrub any reversible base64 temp-password hints previously appended to public.staff.team
UPDATE public.staff
SET team = regexp_replace(team, '(\|\|pw:[a-zA-Z0-9_]+:[01]):[a-zA-Z0-9+/=_-]+\s*$', '\1')
WHERE team ~ '\|\|pw:[a-zA-Z0-9_]+:[01]:';

-- 2. Harden public.admin_reset_user_password: strictly Admin-only (no anon, no non-admin)
CREATE OR REPLACE FUNCTION public.admin_reset_user_password(
  p_email text,
  p_new_password text,
  p_must_change boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_target_uid uuid;
  v_clean_email text := lower(trim(p_email));
  v_clean_pw text := trim(p_new_password);
  v_has_identity boolean := false;
BEGIN
  IF NOT public.is_strict_admin() THEN
    RETURN jsonb_build_object(
      'success', false,
      'message', 'Unauthorized: Only System Administrators can reset user passwords.'
    );
  END IF;

  IF v_clean_email IS NULL OR v_clean_email = '' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Email is required.');
  END IF;

  IF v_clean_pw IS NULL OR length(v_clean_pw) < 8 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Password must be at least 8 characters long.');
  END IF;

  SELECT id INTO v_target_uid
  FROM auth.users
  WHERE lower(email) = v_clean_email
  LIMIT 1;

  IF v_target_uid IS NOT NULL THEN
    UPDATE auth.users
    SET encrypted_password = extensions.crypt(v_clean_pw, extensions.gen_salt('bf', 10)),
        email_confirmed_at = COALESCE(email_confirmed_at, now()),
        confirmation_token = COALESCE(confirmation_token, ''),
        recovery_token = COALESCE(recovery_token, ''),
        email_change_token_new = COALESCE(email_change_token_new, ''),
        email_change = COALESCE(email_change, ''),
        raw_app_meta_data = COALESCE(raw_app_meta_data, '{"provider":"email","providers":["email"]}'::jsonb),
        raw_user_meta_data = COALESCE(
          raw_user_meta_data,
          jsonb_build_object(
            'sub', v_target_uid::text,
            'email', v_clean_email,
            'email_verified', true,
            'phone_verified', false
          )
        ),
        updated_at = now()
    WHERE id = v_target_uid;

    SELECT EXISTS(
      SELECT 1 FROM auth.identities WHERE user_id = v_target_uid AND provider = 'email'
    ) INTO v_has_identity;

    IF NOT v_has_identity THEN
      INSERT INTO auth.identities (
        id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
      ) VALUES (
        extensions.gen_random_uuid(),
        v_target_uid,
        v_target_uid::text,
        jsonb_build_object(
          'sub', v_target_uid::text,
          'email', v_clean_email,
          'email_verified', true,
          'phone_verified', false
        ),
        'email',
        now(),
        now(),
        now()
      );
    END IF;
  ELSE
    v_target_uid := extensions.gen_random_uuid();

    INSERT INTO auth.users (
      instance_id,
      id,
      aud,
      role,
      email,
      encrypted_password,
      email_confirmed_at,
      confirmation_token,
      recovery_token,
      email_change_token_new,
      email_change,
      raw_app_meta_data,
      raw_user_meta_data,
      created_at,
      updated_at,
      is_sso_user,
      is_anonymous
    ) VALUES (
      '00000000-0000-0000-0000-000000000000',
      v_target_uid,
      'authenticated',
      'authenticated',
      v_clean_email,
      extensions.crypt(v_clean_pw, extensions.gen_salt('bf', 10)),
      now(),
      '',
      '',
      '',
      '',
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object(
        'sub', v_target_uid::text,
        'email', v_clean_email,
        'email_verified', true,
        'phone_verified', false
      ),
      now(),
      now(),
      false,
      false
    );

    INSERT INTO auth.identities (
      id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
    ) VALUES (
      extensions.gen_random_uuid(),
      v_target_uid,
      v_target_uid::text,
      jsonb_build_object(
        'sub', v_target_uid::text,
        'email', v_clean_email,
        'email_verified', true,
        'phone_verified', false
      ),
      'email',
      now(),
      now(),
      now()
    );
  END IF;

  UPDATE public.staff
  SET auth_user_id = v_target_uid,
      must_change_password = COALESCE(p_must_change, true),
      password_reset_at = now(),
      team = regexp_replace(COALESCE(team, ''), '(\|\|pw:[a-zA-Z0-9_]+:[01]):[a-zA-Z0-9+/=_-]+\s*$', '\1')
  WHERE lower(email) = v_clean_email;

  RETURN jsonb_build_object(
    'success', true,
    'user_id', v_target_uid,
    'message', 'Password updated and authenticated in Supabase database.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_reset_user_password(text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reset_user_password(text, text, boolean) TO authenticated;

-- 3. Harden public.user_change_own_password: caller must be authenticated AND changing their OWN email (or strict Admin)
CREATE OR REPLACE FUNCTION public.user_change_own_password(
  p_email text,
  p_new_password text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_caller_uid uuid := auth.uid();
  v_caller_email text;
  v_clean_email text := lower(trim(p_email));
  v_clean_pw text := trim(p_new_password);
BEGIN
  IF v_caller_uid IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'message', 'Authentication required to change password.'
    );
  END IF;

  IF v_clean_pw IS NULL OR length(v_clean_pw) < 8 THEN
    RETURN jsonb_build_object(
      'success', false,
      'message', 'New password must be at least 8 characters long.'
    );
  END IF;

  SELECT lower(email) INTO v_caller_email
  FROM auth.users
  WHERE id = v_caller_uid;

  IF v_caller_email IS NULL THEN
    v_caller_email := lower(COALESCE(auth.jwt()->>'email', ''));
  END IF;

  IF v_clean_email <> v_caller_email AND NOT public.is_strict_admin() THEN
    RETURN jsonb_build_object(
      'success', false,
      'message', 'Unauthorized: You can only change your own account password.'
    );
  END IF;

  UPDATE auth.users
  SET encrypted_password = extensions.crypt(v_clean_pw, extensions.gen_salt('bf', 10)),
      updated_at = now()
  WHERE lower(email) = v_clean_email;

  UPDATE public.staff
  SET must_change_password = false,
      password_reset_at = now(),
      team = regexp_replace(COALESCE(team, ''), '(\|\|pw:[a-zA-Z0-9_]+:[01]):[a-zA-Z0-9+/=_-]+\s*$', '\1')
  WHERE lower(email) = v_clean_email;

  RETURN jsonb_build_object(
    'success', true,
    'message', 'Your password has been updated.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.user_change_own_password(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.user_change_own_password(text, text) TO authenticated;

-- 4. Harden public.sync_staff_password_meta: no anon access, caller must own email or be strict Admin, strip any base64 password hint
CREATE OR REPLACE FUNCTION public.sync_staff_password_meta(
  p_email text,
  p_team text,
  p_phone text DEFAULT null,
  p_must_change boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_uid uuid := auth.uid();
  v_caller_email text;
  v_clean_email text := lower(trim(p_email));
  v_safe_team text := regexp_replace(COALESCE(p_team, ''), '(\|\|pw:[a-zA-Z0-9_]+:[01]):[a-zA-Z0-9+/=_-]+\s*$', '\1');
BEGIN
  IF v_caller_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Authentication required.');
  END IF;

  SELECT lower(email) INTO v_caller_email
  FROM auth.users
  WHERE id = v_caller_uid;

  IF v_caller_email IS NULL THEN
    v_caller_email := lower(COALESCE(auth.jwt()->>'email', ''));
  END IF;

  IF v_clean_email <> v_caller_email AND NOT public.is_strict_admin() THEN
    RETURN jsonb_build_object('success', false, 'message', 'Unauthorized.');
  END IF;

  UPDATE public.staff
  SET team = CASE WHEN v_safe_team <> '' THEN v_safe_team ELSE team END,
      phone = CASE WHEN p_phone IS NOT NULL AND trim(p_phone) <> '' THEN trim(p_phone) ELSE phone END,
      must_change_password = COALESCE(p_must_change, must_change_password, false),
      password_reset_at = now()
  WHERE lower(email) = v_clean_email;

  RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE ALL ON FUNCTION public.sync_staff_password_meta(text, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_staff_password_meta(text, text, text, boolean) TO authenticated;

-- 5. Safe Support Contact Lookup for Forgot Password WhatsApp Request
CREATE OR REPLACE FUNCTION public.get_admin_support_contact()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_phone text;
  v_name text;
BEGIN
  SELECT s.phone, s.name INTO v_phone, v_name
  FROM public.staff s
  LEFT JOIN public.user_roles ur ON ur.id = s.assigned_role
  WHERE COALESCE(s.is_active, true) = true
    AND s.phone IS NOT NULL
    AND length(trim(s.phone)) >= 7
    AND (
      lower(COALESCE(ur.key, '')) IN ('administrator', 'admin')
      OR s.role = 1
      OR s.assigned_role = 'a0000000-0000-4000-8000-000000000001'
    )
  ORDER BY s.created_at ASC NULLS LAST
  LIMIT 1;

  RETURN jsonb_build_object(
    'phone', COALESCE(NULLIF(trim(v_phone), ''), '2347071739697'),
    'name', COALESCE(NULLIF(trim(v_name), ''), 'System Administrator')
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_admin_support_contact() TO anon, authenticated;
