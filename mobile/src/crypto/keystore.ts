/**
 * Hardware-backed Android Keystore / iOS Keychain wrapper via expo-secure-store,
 * with a clean in-memory fallback for Node/Vitest unit testing.
 */

const memoryFallback = new Map<string, string>();

async function loadSecureStore(): Promise<typeof import("expo-secure-store") | null> {
  if (typeof process !== "undefined" && process.env?.VITEST) {
    return null;
  }
  try {
    return await import("expo-secure-store");
  } catch {
    return null;
  }
}

export async function readSecure(key: string): Promise<string | null> {
  const store = await loadSecureStore();
  if (!store) return memoryFallback.get(key) ?? null;
  try {
    return await store.getItemAsync(key);
  } catch {
    return memoryFallback.get(key) ?? null;
  }
}

export async function writeSecure(key: string, value: string): Promise<void> {
  memoryFallback.set(key, value);
  const store = await loadSecureStore();
  if (!store) return;
  try {
    await store.setItemAsync(key, value);
  } catch {
    // Fallback stays warm in memory for current session
  }
}

export async function deleteSecure(key: string): Promise<void> {
  memoryFallback.delete(key);
  const store = await loadSecureStore();
  if (!store) return;
  try {
    await store.deleteItemAsync(key);
  } catch {
    // Ignore missing key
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

export function clearMemoryKeystore(): void {
  memoryFallback.clear();
}
