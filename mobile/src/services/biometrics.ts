import {
  PIN_PBKDF2_ITERATIONS,
  fromBase64,
  hashPinPbkdf2,
  randomBytes,
  timingSafeEqualBytes,
  toBase64,
} from "@/crypto/e2ee";
import { deleteSecure, readSecureJson, writeSecureJson } from "@/crypto/keystore";

/**
 * Hardened App Lock (Audit P0-9):
 * - Requires a user-chosen 6–8 digit PIN (zero default/hardcoded "123456" PIN).
 * - Derives PIN digest with PBKDF2-HMAC-SHA256 (>= 100,000 iterations) + 16-byte CSPRNG salt.
 * - Enforces persisted exponential lockout after 5 failed attempts (30s -> 60s -> 120s -> 300s).
 * - Turning lock off deletes `LOCK_KEY` completely.
 */

export interface PinVaultRecord {
  v: 2;
  salt: string;
  hash: string;
  iterations: number;
  biometricEnabled: boolean;
  failedAttempts: number;
  lockedUntilMs: number;
}

export type PinVerifyResult =
  | { ok: true }
  | { ok: false; reason: "WRONG_PIN"; remainingAttempts: number }
  | { ok: false; reason: "LOCKED_OUT"; retryAfterSeconds: number };

const LOCK_KEY = "sf.mobile.lock.v2";
const LEGACY_LOCK_KEY = "sf.mobile.lock.v1";
const PIN_REGEX = /^\d{6,8}$/;
const MAX_FREE_ATTEMPTS = 5;

function lockoutDurationMs(failedAttempts: number): number {
  if (failedAttempts < MAX_FREE_ATTEMPTS) return 0;
  const step = failedAttempts - MAX_FREE_ATTEMPTS;
  const seconds = Math.min(300, 30 * Math.pow(2, step));
  return seconds * 1000;
}

export function isValidPinFormat(pin: string): boolean {
  return PIN_REGEX.test(pin);
}

export async function getLockConfig(): Promise<PinVaultRecord | null> {
  // Clean up any legacy v1 weak-SHA256 / default-PIN record if present
  const legacy = await readSecureJson<Record<string, unknown>>(LEGACY_LOCK_KEY);
  if (legacy) {
    await deleteSecure(LEGACY_LOCK_KEY);
  }
  const rec = await readSecureJson<PinVaultRecord>(LOCK_KEY);
  if (!rec || rec.v !== 2 || typeof rec.salt !== "string" || typeof rec.hash !== "string") {
    return null;
  }
  return rec;
}

export async function savePinLock(pin: string, biometricEnabled: boolean): Promise<void> {
  if (!isValidPinFormat(pin)) {
    throw new Error("INVALID_PIN_FORMAT: PIN must be 6 to 8 digits");
  }
  const salt = toBase64(randomBytes(16));
  const hash = hashPinPbkdf2(pin, salt, PIN_PBKDF2_ITERATIONS);
  const record: PinVaultRecord = {
    v: 2,
    salt,
    hash,
    iterations: PIN_PBKDF2_ITERATIONS,
    biometricEnabled,
    failedAttempts: 0,
    lockedUntilMs: 0,
  };
  await writeSecureJson(LOCK_KEY, record);
}

export async function updateBiometricPreference(enabled: boolean): Promise<boolean> {
  const existing = await getLockConfig();
  if (!existing) {
    // Refuse to enable biometrics without a user-chosen PIN (no hardcoded fallback!)
    return false;
  }
  await writeSecureJson(LOCK_KEY, { ...existing, biometricEnabled: enabled });
  return true;
}

export async function verifyPinCode(
  pin: string,
  nowMs: number = Date.now(),
): Promise<PinVerifyResult> {
  const rec = await getLockConfig();
  if (!rec) return { ok: true };

  if (rec.lockedUntilMs > nowMs) {
    return {
      ok: false,
      reason: "LOCKED_OUT",
      retryAfterSeconds: Math.max(1, Math.ceil((rec.lockedUntilMs - nowMs) / 1000)),
    };
  }

  const candidate = hashPinPbkdf2(pin, rec.salt, rec.iterations);
  const matched = timingSafeEqualBytes(fromBase64(candidate), fromBase64(rec.hash));
  if (matched) {
    if (rec.failedAttempts > 0 || rec.lockedUntilMs > 0) {
      await writeSecureJson(LOCK_KEY, {
        ...rec,
        failedAttempts: 0,
        lockedUntilMs: 0,
      });
    }
    return { ok: true };
  }

  const nextFailures = rec.failedAttempts + 1;
  const lockMs = lockoutDurationMs(nextFailures);
  const lockedUntilMs = lockMs > 0 ? nowMs + lockMs : 0;
  await writeSecureJson(LOCK_KEY, {
    ...rec,
    failedAttempts: nextFailures,
    lockedUntilMs,
  });

  if (lockMs > 0) {
    return {
      ok: false,
      reason: "LOCKED_OUT",
      retryAfterSeconds: Math.ceil(lockMs / 1000),
    };
  }
  return {
    ok: false,
    reason: "WRONG_PIN",
    remainingAttempts: Math.max(0, MAX_FREE_ATTEMPTS - nextFailures),
  };
}

export async function clearLockConfig(): Promise<void> {
  await Promise.all([deleteSecure(LOCK_KEY), deleteSecure(LEGACY_LOCK_KEY)]);
}

export async function isBiometricHardwareAvailable(): Promise<boolean> {
  try {
    const LocalAuth = await import("expo-local-authentication");
    const hasHardware = await LocalAuth.hasHardwareAsync();
    const enrolled = await LocalAuth.isEnrolledAsync();
    return hasHardware && enrolled;
  } catch {
    return false;
  }
}

export async function promptBiometricUnlock(promptMessage: string): Promise<boolean> {
  const cfg = await getLockConfig();
  if (!cfg?.biometricEnabled) return false;
  try {
    const LocalAuth = await import("expo-local-authentication");
    const result = await LocalAuth.authenticateAsync({
      promptMessage,
      cancelLabel: "PIN",
      disableDeviceFallback: true,
    });
    return result.success;
  } catch {
    return false;
  }
}
