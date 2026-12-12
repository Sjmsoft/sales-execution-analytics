import type { User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { getCurrentStaff } from "./staffService";
import {
  getPasswordResetRecord,
  isUuid,
  savePasswordResetRecord,
  unpackStaffTeamAuthMeta,
} from "./userManagementService";

const STORAGE_KEY_CACHED_STAFF = "penedge_cached_staff_v1";
const STORAGE_KEY_CACHED_USER = "penedge_cached_user_v1";

/**
 * Clears cached PII and operational data from localStorage on sign-out,
 * while preserving explicit offline sync queues (penedge_pending_*) so unsynced
 * field work is never silently lost.
 */
export function clearSensitiveLocalCaches(): void {
  try {
    if (typeof localStorage === "undefined") return;
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (
        k === STORAGE_KEY_CACHED_STAFF ||
        k === STORAGE_KEY_CACHED_USER ||
        (k.startsWith("penedge_") &&
          !k.startsWith("penedge_pending_") &&
          !k.startsWith("penedge_sync_") &&
          !k.startsWith("penedge_appearance") &&
          !k.startsWith("penedge_sidebar_") &&
          !k.startsWith("penedge_biometric_"))
      ) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore storage errors
  }
}

function persistAuthSessionCache(user: User | null, staff: any | null) {
  try {
    if (typeof localStorage === "undefined") return;
    if (user) {
      localStorage.setItem(STORAGE_KEY_CACHED_USER, JSON.stringify(user));
    } else {
      localStorage.removeItem(STORAGE_KEY_CACHED_USER);
    }
    if (staff) {
      localStorage.setItem(STORAGE_KEY_CACHED_STAFF, JSON.stringify(staff));
    } else {
      localStorage.removeItem(STORAGE_KEY_CACHED_STAFF);
    }
  } catch {
    // ignore storage errors
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("penedge:auth-updated", {
        detail: { user, staff },
      })
    );
  }
}

export async function signIn(emailOrId: string, password: string) {
  const rawIdentifier = emailOrId.trim();
  const rawPassword = password;
  const trimmedPassword = password.trim();

  if (!rawIdentifier || !rawPassword) {
    throw new Error("Please enter both your email/staff ID and password.");
  }

  // 1. Look up staff record by email or ID so we can resolve Staff ID -> Email,
  // check active status, and sync any remote password reset metadata.
  let staffRow: any = null;
  try {
    if (rawIdentifier.includes("@")) {
      const { data } = await supabase
        .from("staff")
        .select("*")
        .ilike("email", rawIdentifier)
        .maybeSingle();
      staffRow = data;
    } else if (isUuid(rawIdentifier)) {
      const { data } = await supabase
        .from("staff")
        .select("*")
        .eq("id", rawIdentifier)
        .maybeSingle();
      staffRow = data;
    } else {
      const { data } = await supabase
        .from("staff")
        .select("*")
        .or(`email.ilike.${rawIdentifier}%,name.ilike.${rawIdentifier}`)
        .limit(1)
        .maybeSingle();
      staffRow = data;
    }
  } catch (err) {
    console.warn("Staff lookup during signIn notice:", err);
  }

  if (staffRow && staffRow.is_active === false) {
    throw new Error(
      "Your staff account has been deactivated. Please contact your System Administrator."
    );
  }

  const resolvedEmail = (staffRow?.email || rawIdentifier).trim().toLowerCase();

  // Sync any must-change-password flag stored in `public.staff.team` metadata
  let remoteVerifier: string | null = null;
  let remoteMustChange = false;
  if (staffRow?.team) {
    const unpacked = unpackStaffTeamAuthMeta(staffRow.team);
    remoteVerifier = unpacked.passwordVerifier;
    remoteMustChange = unpacked.mustChangeOnLogin;
  }

  const resetRecord = getPasswordResetRecord(resolvedEmail);
  const activeMustChange =
    remoteVerifier !== null
      ? remoteMustChange
      : (resetRecord?.mustChangeOnLogin ?? false);

  // 2. Authenticate strictly via Supabase Auth `signInWithPassword` (genuine server-issued JWT)
  let authRes = await supabase.auth.signInWithPassword({
    email: resolvedEmail,
    password: rawPassword,
  });

  if (authRes.error && trimmedPassword !== rawPassword) {
    authRes = await supabase.auth.signInWithPassword({
      email: resolvedEmail,
      password: trimmedPassword,
    });
  }

  if (!authRes.error && authRes.data?.user) {
    savePasswordResetRecord({
      email: resolvedEmail,
      resetAt: resetRecord?.resetAt || new Date().toISOString(),
      mustChangeOnLogin: activeMustChange,
      deliveryChannels: resetRecord?.deliveryChannels || ["supabase_auth"],
    });

    const staffProfile = await getCurrentStaff(authRes.data.user);
    persistAuthSessionCache(authRes.data.user, staffProfile);
    return authRes.data;
  }

  throw new Error(
    "Invalid login credentials. Please check your email and password (or ask an Administrator to reset your password)."
  );
}

export async function signOut() {
  persistAuthSessionCache(null, null);
  clearSensitiveLocalCaches();
  const { error } = await supabase.auth.signOut();

  if (error) {
    throw error;
  }
}

export async function getCurrentUser() {
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) return user;
  } catch {
    // fallback to cached user
  }

  try {
    const raw =
      typeof localStorage !== "undefined"
        ? localStorage.getItem(STORAGE_KEY_CACHED_USER)
        : null;
    if (raw) return JSON.parse(raw) as User;
  } catch {
    // ignore
  }

  return null;
}
