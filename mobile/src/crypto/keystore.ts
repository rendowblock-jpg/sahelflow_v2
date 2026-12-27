import { fromBase64, randomBytes, toBase64 } from "./e2ee";

/**
 * Hardware-backed Android Keystore / iOS Keychain wrapper via expo-secure-store (Audit P1-27):
 * - Always uses `WHEN_UNLOCKED_THIS_DEVICE_ONLY` accessibility.
 * - Never keeps a plaintext heap mirror (`memoryFallback`) in production; in-memory
 *   storage is strictly restricted to the Vitest test runtime.
 * - Fails closed if SecureStore rejects a write (e.g. >2048B) instead of silently swallowing.
 * - Stores a single 32-byte DEK in Keystore (`sf.mobile.dek.v1`) used to AES-256-GCM
 *   encrypt larger vaults & local SQLite PII tables without ever exceeding 2048 bytes.
 */

const isVitest = (): boolean =>
  typeof process !== "undefined" && Boolean(process.env?.VITEST);

const testMemoryStore = new Map<string, string>();
const MAX_SECURE_STORE_BYTES = 1800;
const DEK_KEY = "sf.mobile.dek.v1";

async function loadSecureStore(): Promise<typeof import("expo-secure-store") | null> {
  if (isVitest()) {
    return null;
  }
  return import("expo-secure-store");
}

export async function readSecure(key: string): Promise<string | null> {
  if (isVitest()) {
    return testMemoryStore.get(key) ?? null;
  }
  const store = await loadSecureStore();
  if (!store) {
    throw new Error("SECURE_STORE_UNAVAILABLE");
  }
  return store.getItemAsync(key, {
    keychainAccessible: store.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function writeSecure(key: string, value: string): Promise<void> {
  if (value.length > MAX_SECURE_STORE_BYTES) {
    throw new Error(
      `SECURE_STORE_PAYLOAD_TOO_LARGE: key "${key}" (${value.length} chars) exceeds Android Keystore safe limit; encrypt with local DEK in SQLite instead.`,
    );
  }
  if (isVitest()) {
    testMemoryStore.set(key, value);
    return;
  }
  const store = await loadSecureStore();
  if (!store) {
    throw new Error("SECURE_STORE_UNAVAILABLE");
  }
  await store.setItemAsync(key, value, {
    keychainAccessible: store.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function deleteSecure(key: string): Promise<void> {
  if (isVitest()) {
    testMemoryStore.delete(key);
    return;
  }
  const store = await loadSecureStore();
  if (!store) return;
  try {
    await store.deleteItemAsync(key);
  } catch {
    // Key already absent
  }
}

export async function readSecureJson<T>(key: string): Promise<T | null> {
  const raw = await readSecure(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function writeSecureJson(key: string, value: unknown): Promise<void> {
  await writeSecure(key, JSON.stringify(value));
}

/**
 * Returns the device's hardware-protected 32-byte AES-256-GCM DEK (44 chars base64 in Keystore),
 * generating one on first use. Used to encrypt local SQLite PII tables & the Autonomous Vault.
 */
export async function getOrCreateLocalDek(): Promise<Uint8Array> {
  const existing = await readSecure(DEK_KEY);
  if (existing) {
    const raw = fromBase64(existing);
    if (raw.byteLength === 32) return raw;
  }
  const fresh = randomBytes(32);
  await writeSecure(DEK_KEY, toBase64(fresh));
  return fresh;
}

export async function rotateAndDeleteLocalDek(): Promise<void> {
  await deleteSecure(DEK_KEY);
}

export function clearMemoryKeystore(): void {
  if (isVitest()) {
    testMemoryStore.clear();
  }
}
