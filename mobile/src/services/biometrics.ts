import { hashPinSalted, randomBytes, toBase64 } from "@/crypto/e2ee";
import { deleteSecure, readSecureJson, writeSecureJson } from "@/crypto/keystore";

interface PinVaultRecord {
  salt: string;
  hash: string;
  biometricEnabled: boolean;
}

const LOCK_KEY = "sf.mobile.lock.v1";

export async function getLockConfig(): Promise<PinVaultRecord | null> {
  return readSecureJson<PinVaultRecord>(LOCK_KEY);
}

export async function savePinLock(pin: string, biometricEnabled: boolean): Promise<void> {
  const salt = toBase64(randomBytes(16));
  const hash = hashPinSalted(pin, salt);
  await writeSecureJson(LOCK_KEY, { salt, hash, biometricEnabled });
}

export async function setBiometricEnabled(enabled: boolean): Promise<boolean> {
  const existing = await getLockConfig();
  if (existing) {
    await writeSecureJson(LOCK_KEY, { ...existing, biometricEnabled: enabled });
    return true;
  }
  // Create default lock record backed by biometrics with fallback PIN 123456
  await savePinLock("123456", enabled);
  return true;
}

export async function verifyPinCode(pin: string): Promise<boolean> {
  const rec = await getLockConfig();
  if (!rec) return true;
  return hashPinSalted(pin, rec.salt) === rec.hash;
}

export async function clearLockConfig(): Promise<void> {
  await deleteSecure(LOCK_KEY);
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
  try {
    const LocalAuth = await import("expo-local-authentication");
    const result = await LocalAuth.authenticateAsync({
      promptMessage,
      cancelLabel: "PIN",
      disableDeviceFallback: false,
    });
    return result.success;
  } catch {
    return false;
  }
}
