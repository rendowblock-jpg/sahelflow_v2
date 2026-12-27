import type {
  MobileConversation,
  MobileOrder,
  MobileProduct,
  OutboxCommand,
} from "./types";

/**
 * Local persistent operational mirror backed by expo-sqlite on Android/iOS,
 * with a clean synchronous-equivalent in-memory store for Node/Vitest tests.
 * Stores all orders, products, conversations, and idempotent outbox commands
 * so the seller can operate 100% smoothly offline or while the Windows PC is off.
 */

export interface SnapshotState {
  orders: MobileOrder[];
  products: MobileProduct[];
  conversations: MobileConversation[];
  outbox: OutboxCommand[];
  storefrontActive: boolean;
  lastPcSyncAt: string | null;
}

const memoryKv = new Map<string, string>();
let sqliteDbPromise: Promise<import("expo-sqlite").SQLiteDatabase | null> | null = null;

async function getSqliteDb(): Promise<import("expo-sqlite").SQLiteDatabase | null> {
  if (typeof process !== "undefined" && process.env?.VITEST) return null;
  if (!sqliteDbPromise) {
    sqliteDbPromise = (async () => {
      try {
        const SQLite = await import("expo-sqlite");
        const db = await SQLite.openDatabaseAsync("sahelflow_mobile_v1.db");
        await db.execAsync(`
          CREATE TABLE IF NOT EXISTS sf_kv (
            key TEXT PRIMARY KEY NOT NULL,
            value TEXT NOT NULL,
            updated_at INTEGER NOT NULL
          );
        `);
        return db;
      } catch {
        return null;
      }
    })();
  }
  return sqliteDbPromise;
}

async function kvGet(key: string): Promise<string | null> {
  const db = await getSqliteDb();
  if (!db) return memoryKv.get(key) ?? null;
  try {
    const row = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM sf_kv WHERE key = ?",
      [key],
    );
    return row?.value ?? memoryKv.get(key) ?? null;
  } catch {
    return memoryKv.get(key) ?? null;
  }
}

async function kvSet(key: string, value: string): Promise<void> {
  memoryKv.set(key, value);
  const db = await getSqliteDb();
  if (!db) return;
  try {
    await db.runAsync(
      "INSERT INTO sf_kv (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
      [key, value, Date.now()],
    );
  } catch {
    // Keep in-memory state intact
  }
}

async function kvClearAll(): Promise<void> {
  memoryKv.clear();
  const db = await getSqliteDb();
  if (!db) return;
  try {
    await db.runAsync("DELETE FROM sf_kv");
  } catch {
    // Ignore
  }
}

const SNAPSHOT_KEY = "sf.mobile.snapshot.v1";

export async function loadLocalSnapshot(): Promise<SnapshotState | null> {
  const raw = await kvGet(SNAPSHOT_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SnapshotState;
  } catch {
    return null;
  }
}

export async function saveLocalSnapshot(snapshot: SnapshotState): Promise<void> {
  await kvSet(SNAPSHOT_KEY, JSON.stringify(snapshot));
}

export async function wipeLocalDatabase(): Promise<void> {
  await kvClearAll();
}
