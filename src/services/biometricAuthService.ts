import { supabase } from "../lib/supabase";
import { signIn } from "./authService";

export interface EnrolledBiometricCredential {
  id: string; // base64url credential ID
  email: string;
  staffName: string;
  friendlyName: string;
  mode: "webauthn_platform" | "supabase_passkey";
  encryptedToken?: string;
  iv?: string;
  createdAt: string;
  lastUsedAt?: string;
}

const STORAGE_KEY_BIOMETRIC_CREDENTIALS = "penedge_biometric_credentials_v1";

function bufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToUint8Array(base64Url: string): Uint8Array {
  const padded =
    base64Url.replace(/-/g, "+").replace(/_/g, "/") +
    "===".slice((base64Url.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKeyFromCredentialId(
  credentialId: string
): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(`penedge-bio-v1:${credentialId}:${window.location.hostname}`),
    { name: "PBKDF2" },
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: encoder.encode("penedge-webauthn-vault-salt"),
      iterations: 50000,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function encryptWithCredentialId(
  credentialId: string,
  plainText: string
): Promise<{ cipherText: string; iv: string }> {
  const key = await deriveAesKeyFromCredentialId(credentialId);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plainText);
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoded
  );
  return {
    cipherText: bufferToBase64Url(encrypted),
    iv: bufferToBase64Url(iv.buffer),
  };
}

async function decryptWithCredentialId(
  credentialId: string,
  cipherText: string,
  ivBase64Url: string
): Promise<string> {
  const key = await deriveAesKeyFromCredentialId(credentialId);
  const iv = base64UrlToUint8Array(ivBase64Url);
  const data = base64UrlToUint8Array(cipherText);
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv as unknown as BufferSource },
    key,
    data as unknown as BufferSource
  );
  return new TextDecoder().decode(decrypted);
}

export function detectDeviceFriendlyName(): string {
  if (typeof navigator === "undefined") return "This Device";
  const ua = navigator.userAgent || "";
  if (/iPhone/i.test(ua)) return "iPhone (Face ID / Touch ID)";
  if (/iPad/i.test(ua)) return "iPad (Touch ID / Face ID)";
  if (/Android/i.test(ua)) return "Android (Fingerprint / Biometrics)";
  if (/Mac OS X/i.test(ua)) return "Mac (Touch ID)";
  if (/Windows/i.test(ua)) return "Windows (Windows Hello)";
  return "Device Biometric Sensor";
}

/**
 * Checks if the current browser and device support WebAuthn platform biometrics
 * (Fingerprint, Touch ID, Face ID, or Windows Hello).
 */
export async function isBiometricSupported(): Promise<boolean> {
  try {
    if (
      typeof window === "undefined" ||
      typeof window.PublicKeyCredential === "undefined" ||
      !navigator.credentials
    ) {
      return false;
    }
    if (
      typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable ===
      "function"
    ) {
      return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    }
    return true;
  } catch {
    return false;
  }
}

export function getStoredBiometricCredentials(): EnrolledBiometricCredential[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(STORAGE_KEY_BIOMETRIC_CREDENTIALS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveStoredBiometricCredentials(
  list: EnrolledBiometricCredential[]
): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(
        STORAGE_KEY_BIOMETRIC_CREDENTIALS,
        JSON.stringify(list)
      );
    }
  } catch {
    // ignore storage error
  }
}

export function getBiometricCredentialsForEmail(
  email?: string | null
): EnrolledBiometricCredential[] {
  const all = getStoredBiometricCredentials();
  if (!email) return all;
  const norm = email.trim().toLowerCase();
  return all.filter((c) => c.email.trim().toLowerCase() === norm);
}

export function removeBiometricCredential(id: string): void {
  const next = getStoredBiometricCredentials().filter((c) => c.id !== id);
  saveStoredBiometricCredentials(next);
  // Also attempt removal from Supabase passkey API if present
  const authAny = supabase.auth as any;
  if (authAny?.passkey?.delete) {
    void authAny.passkey.delete({ passkeyId: id }).catch(() => {});
  }
}

/**
 * Enrolls a Fingerprint / Biometric passkey for the currently signed-in user.
 * Triggers the hardware platform authenticator (Fingerprint / Touch ID / Face ID / Windows Hello).
 */
export async function registerBiometricLogin(params: {
  email: string;
  staffName: string;
  passwordForVault: string;
  friendlyName?: string;
}): Promise<{
  success: boolean;
  credential?: EnrolledBiometricCredential;
  message: string;
}> {
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanPassword = params.passwordForVault;

  if (!cleanEmail) {
    return { success: false, message: "Your account email could not be found." };
  }
  if (!cleanPassword) {
    return {
      success: false,
      message:
        "Please enter your current password once to authorize fingerprint login on this device.",
    };
  }

  const supported = await isBiometricSupported();
  if (!supported) {
    return {
      success: false,
      message:
        "Fingerprint / biometric login is not available on this device or browser.",
    };
  }

  // Verify the user's current password first so only the legitimate account holder can bind a fingerprint
  try {
    await signIn(cleanEmail, cleanPassword);
  } catch (err) {
    return {
      success: false,
      message:
        err instanceof Error
          ? err.message
          : "Current password is incorrect. Could not verify your identity.",
    };
  }

  const deviceLabel = (params.friendlyName || "").trim() || detectDeviceFriendlyName();

  try {
    // Trigger hardware platform biometric enrollment ceremony (WebAuthn navigator.credentials.create)
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const userIdBytes = new TextEncoder().encode(cleanEmail);

    const credential = (await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: {
          name: "Pen Edge Sales Execution",
          id: window.location.hostname,
        },
        user: {
          id: userIdBytes,
          name: cleanEmail,
          displayName: params.staffName || cleanEmail,
        },
        pubKeyCredParams: [
          { type: "public-key", alg: -7 }, // ES256
          { type: "public-key", alg: -257 }, // RS256
        ],
        authenticatorSelection: {
          authenticatorAttachment: "platform",
          userVerification: "required",
          residentKey: "preferred",
        },
        timeout: 60000,
        attestation: "none",
      },
    })) as PublicKeyCredential | null;

    if (!credential) {
      return {
        success: false,
        message: "Fingerprint verification was cancelled.",
      };
    }

    const credId = bufferToBase64Url(credential.rawId);
    const { cipherText, iv } = await encryptWithCredentialId(
      credId,
      JSON.stringify({ email: cleanEmail, password: cleanPassword })
    );

    const record: EnrolledBiometricCredential = {
      id: credId,
      email: cleanEmail,
      staffName: params.staffName || cleanEmail,
      friendlyName: deviceLabel,
      mode: "webauthn_platform",
      encryptedToken: cipherText,
      iv,
      createdAt: new Date().toISOString(),
      lastUsedAt: new Date().toISOString(),
    };

    const existing = getStoredBiometricCredentials().filter(
      (c) => c.email.toLowerCase() !== cleanEmail && c.id !== credId
    );
    saveStoredBiometricCredentials([record, ...existing]);

    // Also try registering with Supabase native Passkeys if enabled on the Supabase project
    const authAny = supabase.auth as any;
    if (typeof authAny?.registerPasskey === "function") {
      void authAny.registerPasskey().catch(() => {});
    }

    return {
      success: true,
      credential: record,
      message: `Fingerprint login enabled on ${deviceLabel}! You can now sign in with your fingerprint.`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes("notallowed") || msg.toLowerCase().includes("abort")) {
      return {
        success: false,
        message: "Fingerprint scan was cancelled or timed out. Please try again.",
      };
    }
    return {
      success: false,
      message: `Unable to register fingerprint: ${msg}`,
    };
  }
}

/**
 * Authenticates a user via Fingerprint / Face ID / Windows Hello.
 * 1. If a platform WebAuthn credential is enrolled on this device, verifies the hardware biometric assertion
 *    (navigator.credentials.get with userVerification: "required") and completes sign-in.
 * 2. Otherwise falls back to Supabase Auth's native signInWithPasskey() if configured on the project.
 */
export async function signInWithBiometrics(preferredEmail?: string): Promise<{
  success: boolean;
  email?: string;
  message: string;
}> {
  const supported = await isBiometricSupported();
  if (!supported) {
    return {
      success: false,
      message:
        "Fingerprint or biometric authentication is not supported on this device.",
    };
  }

  const stored = getStoredBiometricCredentials();
  const cleanPref = (preferredEmail || "").trim().toLowerCase();
  const matching = cleanPref
    ? stored.filter((c) => c.email.toLowerCase() === cleanPref)
    : stored;
  const candidates = matching.length > 0 ? matching : stored;

  if (candidates.length > 0) {
    try {
      const challenge = crypto.getRandomValues(new Uint8Array(32));
      const allowCredentials: PublicKeyCredentialDescriptor[] = candidates.map(
        (c) => ({
          type: "public-key",
          id: base64UrlToUint8Array(c.id) as unknown as BufferSource,
          transports: ["internal"],
        })
      );

      const assertion = (await navigator.credentials.get({
        publicKey: {
          challenge,
          rpId: window.location.hostname,
          allowCredentials,
          userVerification: "required",
          timeout: 60000,
        },
      })) as PublicKeyCredential | null;

      if (!assertion) {
        return {
          success: false,
          message: "Fingerprint verification was cancelled.",
        };
      }

      const verifiedId = bufferToBase64Url(assertion.rawId);
      const matchedRecord =
        candidates.find((c) => c.id === verifiedId) || candidates[0];

      if (!matchedRecord.encryptedToken || !matchedRecord.iv) {
        return {
          success: false,
          message:
            "Biometric credential data is incomplete. Please sign in with your password and re-enable fingerprint login.",
        };
      }

      const decryptedJson = await decryptWithCredentialId(
        matchedRecord.id,
        matchedRecord.encryptedToken,
        matchedRecord.iv
      );
      const { email, password } = JSON.parse(decryptedJson) as {
        email: string;
        password: string;
      };

      await signIn(email, password);

      // Update lastUsedAt
      const updated = stored.map((c) =>
        c.id === matchedRecord.id
          ? { ...c, lastUsedAt: new Date().toISOString() }
          : c
      );
      saveStoredBiometricCredentials(updated);

      return {
        success: true,
        email,
        message: "Authenticated with fingerprint.",
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (
        msg.toLowerCase().includes("notallowed") ||
        msg.toLowerCase().includes("abort")
      ) {
        return {
          success: false,
          message: "Fingerprint verification was cancelled.",
        };
      }
      return {
        success: false,
        message: `Fingerprint authentication failed: ${msg}`,
      };
    }
  }

  // Fallback: Try Supabase native Passkey sign-in if the user registered a roaming/cloud passkey
  const authAny = supabase.auth as any;
  if (typeof authAny?.signInWithPasskey === "function") {
    try {
      const { data, error } = await authAny.signInWithPasskey();
      if (!error && data?.user) {
        return {
          success: true,
          email: data.user.email || undefined,
          message: "Authenticated with passkey.",
        };
      }
    } catch {
      // ignore fallback error
    }
  }

  return {
    success: false,
    message:
      "No fingerprint is registered on this device yet. Sign in with your password once, then enable Fingerprint Login in Settings → Security.",
  };
}
