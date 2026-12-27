import { openLocalRecord, sealLocalRecord } from "@/crypto/e2ee";
import { getOrCreateLocalDek, rotateAndDeleteLocalDek } from "@/crypto/keystore";

import type {
  AutonomousVault,
  DashboardProjectionMetrics,
  MobileConversation,
  MobileOrder,
  MobileProduct,
  OutboxCommand,
} from "./types";

/**
 * Normalized, Encrypted Local SQLite Mirror (Audit P1-27, P2-1, P3-Mob):
 * - Separates `orders`, `products`, `conversations`, `outbox`, `vault_blob`, `sync_meta`,
 *   and non-sensitive `ui_prefs` into normalized SQLite tables (never one monolithic JSON blob).
 * - Encrypts all sensitive business/PII records (`orders`, `conversations`, `outbox`, `vault_blob`)
 *   with AES-256-GCM under the Android Keystore 32-byte DEK before persisting to SQLite.
 * - Stores non-sensitive UI preferences (`locale`, `theme.mode`, `theme.accent`) in `ui_prefs`
 *   instead of hitting Android Keystore on every render/boot.
 * - Prunes terminal outbox rows older than 7 days (or beyond 50 terminal rows).
 */

export interface SnapshotState {
  orders: MobileOrder[];
  products: MobileProduct[];
  conversations: MobileConversation[];
  outbox: OutboxCommand[];
  storefrontActive: boolean;
  lastPcSyncAt: string | null;
  dashboardMetrics?: DashboardProjectionMetrics | null;
}

const isVitest = (): boolean =>
  typeof process !== "undefined" && Boolean(process.env?.VITEST);

// In-memory test mirror used ONLY in Vitest (never in production)
const testTables = {
  orders: new Map<string, string>(),
  products: new Map<string, string>(),
  conversations: new Map<string, string>(),
  outbox: new Map<string, string>(),
  vault: new Map<string, string>(),
  syncMeta: new Map<string, string>(),
  uiPrefs: new Map<string, string>(),
};

let sqliteDbPromise: Promise<import("expo-sqlite").SQLiteDatabase | null> | null = null;

async function getSqliteDb(): Promise<import("expo-sqlite").SQLiteDatabase | null> {
  if (isVitest()) return null;
  if (!sqliteDbPromise) {
    sqliteDbPromise = (async () => {
      const SQLite = await import("expo-sqlite");
      const db = await SQLite.openDatabaseAsync("sahelflow_mobile_v2.db");
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = FULL;
        CREATE TABLE IF NOT EXISTS sf_orders (
          id TEXT PRIMARY KEY NOT NULL,
          updated_at TEXT NOT NULL,
          ciphertext TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sf_products (
          id TEXT PRIMARY KEY NOT NULL,
          payload TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sf_conversations (
          id TEXT PRIMARY KEY NOT NULL,
          last_at TEXT NOT NULL,
          ciphertext TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sf_outbox (
          id TEXT PRIMARY KEY NOT NULL,
          state TEXT NOT NULL,
          created_at TEXT NOT NULL,
          ciphertext TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sf_vault (
          slot TEXT PRIMARY KEY NOT NULL,
          updated_at INTEGER NOT NULL,
          ciphertext TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sf_sync_meta (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sf_ui_prefs (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL
        );
      `);
      return db;
    })();
  }
  return sqliteDbPromise;
}

// ---------------------------------------------------------------------------
// Non-sensitive UI Preferences (locale, theme mode, accent — out of Keystore)
// ---------------------------------------------------------------------------

export async function readUiPref(key: string): Promise<string | null> {
  if (isVitest()) return testTables.uiPrefs.get(key) ?? null;
  try {
    const db = await getSqliteDb();
    if (!db) return null;
    const row = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM sf_ui_prefs WHERE key = ?",
      [key],
    );
    return row?.value ?? null;
  } catch {
    return null;
  }
}

export async function writeUiPref(key: string, value: string): Promise<void> {
  if (isVitest()) {
    testTables.uiPrefs.set(key, value);
    return;
  }
  try {
    const db = await getSqliteDb();
    if (!db) return;
    await db.runAsync(
      "INSERT INTO sf_ui_prefs (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      [key, value],
    );
  } catch {
    // Non-critical UI pref write failure
  }
}

// ---------------------------------------------------------------------------
// Sync Metadata (monotonic projection sequences, storefront receipt cursor)
// ---------------------------------------------------------------------------

export async function readSyncMeta(key: string): Promise<string | null> {
  if (isVitest()) return testTables.syncMeta.get(key) ?? null;
  const db = await getSqliteDb();
  if (!db) return null;
  const row = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM sf_sync_meta WHERE key = ?",
    [key],
  );
  return row?.value ?? null;
}

export async function writeSyncMeta(key: string, value: string): Promise<void> {
  if (isVitest()) {
    testTables.syncMeta.set(key, value);
    return;
  }
  const db = await getSqliteDb();
  if (!db) return;
  await db.runAsync(
    "INSERT INTO sf_sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [key, value],
  );
}

// ---------------------------------------------------------------------------
// Encrypted Autonomous Vault (Keystore 32-byte DEK -> SQLite `sf_vault`)
// ---------------------------------------------------------------------------

const VAULT_SLOT = "primary";
const VAULT_AAD = "sf.mobile.vault.v2";

export async function saveEncryptedVault(vault: AutonomousVault): Promise<void> {
  const dek = await getOrCreateLocalDek();
  const sealed = sealLocalRecord(JSON.stringify(vault), dek, VAULT_AAD);
  if (isVitest()) {
    testTables.vault.set(VAULT_SLOT, sealed);
    return;
  }
  const db = await getSqliteDb();
  if (!db) return;
  await db.runAsync(
    "INSERT INTO sf_vault (slot, updated_at, ciphertext) VALUES (?, ?, ?) ON CONFLICT(slot) DO UPDATE SET updated_at = excluded.updated_at, ciphertext = excluded.ciphertext",
    [VAULT_SLOT, Date.now(), sealed],
  );
}

export async function loadEncryptedVault(): Promise<AutonomousVault | null> {
  let raw: string | null = null;
  if (isVitest()) {
    raw = testTables.vault.get(VAULT_SLOT) ?? null;
  } else {
    const db = await getSqliteDb();
    if (!db) return null;
    const row = await db.getFirstAsync<{ ciphertext: string }>(
      "SELECT ciphertext FROM sf_vault WHERE slot = ?",
      [VAULT_SLOT],
    );
    raw = row?.ciphertext ?? null;
  }
  if (!raw) return null;
  try {
    const dek = await getOrCreateLocalDek();
    const json = openLocalRecord(raw, dek, VAULT_AAD);
    return JSON.parse(json) as AutonomousVault;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Outbox Pruning Helper
// ---------------------------------------------------------------------------

const TERMINAL_OUTBOX_STATES = new Set(["committed", "rejected", "failed"]);
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_TERMINAL_OUTBOX_ROWS = 50;

export function pruneTerminalOutbox(
  outbox: readonly OutboxCommand[],
  nowMs: number = Date.now(),
): OutboxCommand[] {
  const active: OutboxCommand[] = [];
  const terminal: OutboxCommand[] = [];
  for (const cmd of outbox) {
    if (TERMINAL_OUTBOX_STATES.has(cmd.state)) {
      const ts = Date.parse(cmd.createdAt);
      if (Number.isFinite(ts) && nowMs - ts <= SEVEN_DAYS_MS) {
        terminal.push(cmd);
      }
    } else {
      active.push(cmd);
    }
  }
  return [...active, ...terminal.slice(0, MAX_TERMINAL_OUTBOX_ROWS)];
}

// ---------------------------------------------------------------------------
// Full Normalized Operational Snapshot Load & Save (Encrypted at Rest)
// ---------------------------------------------------------------------------

export async function saveLocalSnapshot(snapshot: SnapshotState): Promise<void> {
  const dek = await getOrCreateLocalDek();
  const prunedOutbox = pruneTerminalOutbox(snapshot.outbox);

  if (isVitest()) {
    testTables.orders.clear();
    for (const o of snapshot.orders) {
      testTables.orders.set(o.id, sealLocalRecord(JSON.stringify(o), dek, `order:${o.id}`));
    }
    testTables.products.clear();
    for (const p of snapshot.products) {
      testTables.products.set(p.id, JSON.stringify(p));
    }
    testTables.conversations.clear();
    for (const c of snapshot.conversations) {
      testTables.conversations.set(
        c.id,
        sealLocalRecord(JSON.stringify(c), dek, `conv:${c.id}`),
      );
    }
    testTables.outbox.clear();
    for (const cmd of prunedOutbox) {
      testTables.outbox.set(
        cmd.id,
        sealLocalRecord(JSON.stringify(cmd), dek, `outbox:${cmd.id}`),
      );
    }
    testTables.syncMeta.set("storefrontActive", snapshot.storefrontActive ? "1" : "0");
    testTables.syncMeta.set("lastPcSyncAt", snapshot.lastPcSyncAt ?? "");
    testTables.syncMeta.set(
      "dashboardMetrics",
      snapshot.dashboardMetrics ? JSON.stringify(snapshot.dashboardMetrics) : "",
    );
    return;
  }

  const db = await getSqliteDb();
  if (!db) return;

  await db.withTransactionAsync(async () => {
    await db.runAsync("DELETE FROM sf_orders");
    for (const o of snapshot.orders) {
      const ct = sealLocalRecord(JSON.stringify(o), dek, `order:${o.id}`);
      await db.runAsync(
        "INSERT INTO sf_orders (id, updated_at, ciphertext) VALUES (?, ?, ?)",
        [o.id, o.updatedAt, ct],
      );
    }

    await db.runAsync("DELETE FROM sf_products");
    for (const p of snapshot.products) {
      await db.runAsync("INSERT INTO sf_products (id, payload) VALUES (?, ?)", [
        p.id,
        JSON.stringify(p),
      ]);
    }

    await db.runAsync("DELETE FROM sf_conversations");
    for (const c of snapshot.conversations) {
      const ct = sealLocalRecord(JSON.stringify(c), dek, `conv:${c.id}`);
      await db.runAsync(
        "INSERT INTO sf_conversations (id, last_at, ciphertext) VALUES (?, ?, ?)",
        [c.id, c.lastMessageAt, ct],
      );
    }

    await db.runAsync("DELETE FROM sf_outbox");
    for (const cmd of prunedOutbox) {
      const ct = sealLocalRecord(JSON.stringify(cmd), dek, `outbox:${cmd.id}`);
      await db.runAsync(
        "INSERT INTO sf_outbox (id, state, created_at, ciphertext) VALUES (?, ?, ?, ?)",
        [cmd.id, cmd.state, cmd.createdAt, ct],
      );
    }

    await db.runAsync(
      "INSERT INTO sf_sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      ["storefrontActive", snapshot.storefrontActive ? "1" : "0"],
    );
    await db.runAsync(
      "INSERT INTO sf_sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      ["lastPcSyncAt", snapshot.lastPcSyncAt ?? ""],
    );
    await db.runAsync(
      "INSERT INTO sf_sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      [
        "dashboardMetrics",
        snapshot.dashboardMetrics ? JSON.stringify(snapshot.dashboardMetrics) : "",
      ],
    );
  });
}

export async function loadLocalSnapshot(): Promise<SnapshotState | null> {
  const dek = await getOrCreateLocalDek();

  if (isVitest()) {
    if (
      testTables.orders.size === 0 &&
      testTables.products.size === 0 &&
      testTables.conversations.size === 0 &&
      testTables.outbox.size === 0 &&
      !testTables.syncMeta.has("lastPcSyncAt")
    ) {
      return null;
    }
    const orders: MobileOrder[] = [];
    for (const [id, ct] of testTables.orders.entries()) {
      try {
        orders.push(JSON.parse(openLocalRecord(ct, dek, `order:${id}`)) as MobileOrder);
      } catch {
        // Skip undecryptable row
      }
    }
    const products: MobileProduct[] = [];
    for (const raw of testTables.products.values()) {
      try {
        products.push(JSON.parse(raw) as MobileProduct);
      } catch {
        // Skip malformed row
      }
    }
    const conversations: MobileConversation[] = [];
    for (const [id, ct] of testTables.conversations.entries()) {
      try {
        conversations.push(
          JSON.parse(openLocalRecord(ct, dek, `conv:${id}`)) as MobileConversation,
        );
      } catch {
        // Skip undecryptable row
      }
    }
    const outbox: OutboxCommand[] = [];
    for (const [id, ct] of testTables.outbox.entries()) {
      try {
        outbox.push(JSON.parse(openLocalRecord(ct, dek, `outbox:${id}`)) as OutboxCommand);
      } catch {
        // Skip undecryptable row
      }
    }
    const lastSyncRaw = testTables.syncMeta.get("lastPcSyncAt") ?? "";
    const dashRaw = testTables.syncMeta.get("dashboardMetrics") ?? "";
    let dashboardMetrics: DashboardProjectionMetrics | null = null;
    if (dashRaw) {
      try {
        dashboardMetrics = JSON.parse(dashRaw) as DashboardProjectionMetrics;
      } catch {
        dashboardMetrics = null;
      }
    }
    return {
      orders,
      products,
      conversations,
      outbox: pruneTerminalOutbox(outbox),
      storefrontActive: testTables.syncMeta.get("storefrontActive") === "1",
      lastPcSyncAt: lastSyncRaw || null,
      dashboardMetrics,
    };
  }

  const db = await getSqliteDb();
  if (!db) return null;

  const [orderRows, prodRows, convRows, outboxRows, metaRows] = await Promise.all([
    db.getAllAsync<{ id: string; ciphertext: string }>(
      "SELECT id, ciphertext FROM sf_orders ORDER BY updated_at DESC",
    ),
    db.getAllAsync<{ payload: string }>("SELECT payload FROM sf_products"),
    db.getAllAsync<{ id: string; ciphertext: string }>(
      "SELECT id, ciphertext FROM sf_conversations ORDER BY last_at DESC",
    ),
    db.getAllAsync<{ id: string; ciphertext: string }>(
      "SELECT id, ciphertext FROM sf_outbox ORDER BY created_at DESC",
    ),
    db.getAllAsync<{ key: string; value: string }>("SELECT key, value FROM sf_sync_meta"),
  ]);

  if (
    orderRows.length === 0 &&
    prodRows.length === 0 &&
    convRows.length === 0 &&
    outboxRows.length === 0 &&
    metaRows.length === 0
  ) {
    return null;
  }

  const orders: MobileOrder[] = [];
  for (const row of orderRows) {
    try {
      orders.push(JSON.parse(openLocalRecord(row.ciphertext, dek, `order:${row.id}`)) as MobileOrder);
    } catch {
      // Skip corrupt row
    }
  }
  const products: MobileProduct[] = [];
  for (const row of prodRows) {
    try {
      products.push(JSON.parse(row.payload) as MobileProduct);
    } catch {
      // Skip corrupt row
    }
  }
  const conversations: MobileConversation[] = [];
  for (const row of convRows) {
    try {
      conversations.push(
        JSON.parse(openLocalRecord(row.ciphertext, dek, `conv:${row.id}`)) as MobileConversation,
      );
    } catch {
      // Skip corrupt row
    }
  }
  const outbox: OutboxCommand[] = [];
  for (const row of outboxRows) {
    try {
      outbox.push(
        JSON.parse(openLocalRecord(row.ciphertext, dek, `outbox:${row.id}`)) as OutboxCommand,
      );
    } catch {
      // Skip corrupt row
    }
  }

  const meta = new Map(metaRows.map((m) => [m.key, m.value]));
  const dashRaw = meta.get("dashboardMetrics") ?? "";
  let dashboardMetrics: DashboardProjectionMetrics | null = null;
  if (dashRaw) {
    try {
      dashboardMetrics = JSON.parse(dashRaw) as DashboardProjectionMetrics;
    } catch {
      dashboardMetrics = null;
    }
  }

  return {
    orders,
    products,
    conversations,
    outbox: pruneTerminalOutbox(outbox),
    storefrontActive: meta.get("storefrontActive") === "1",
    lastPcSyncAt: meta.get("lastPcSyncAt") || null,
    dashboardMetrics,
  };
}

export async function wipeLocalDatabase(): Promise<void> {
  testTables.orders.clear();
  testTables.products.clear();
  testTables.conversations.clear();
  testTables.outbox.clear();
  testTables.vault.clear();
  testTables.syncMeta.clear();
  await rotateAndDeleteLocalDek();
  if (isVitest()) return;
  const db = await getSqliteDb();
  if (!db) return;
  await db.withTransactionAsync(async () => {
    await db.runAsync("DELETE FROM sf_orders");
    await db.runAsync("DELETE FROM sf_products");
    await db.runAsync("DELETE FROM sf_conversations");
    await db.runAsync("DELETE FROM sf_outbox");
    await db.runAsync("DELETE FROM sf_vault");
    await db.runAsync("DELETE FROM sf_sync_meta");
  });
}
