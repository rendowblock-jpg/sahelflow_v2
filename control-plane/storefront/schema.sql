CREATE TABLE IF NOT EXISTS storefront (
  storefront_id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL,
  shop_id TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  receipt_encryption_public_key TEXT NOT NULL,
  active_release_id TEXT,
  state TEXT NOT NULL DEFAULT 'active' CHECK(state IN ('active','paused')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(workspace_id, shop_id)
);

CREATE TABLE IF NOT EXISTS storefront_release (
  release_id TEXT PRIMARY KEY NOT NULL,
  storefront_id TEXT NOT NULL,
  parent_release_id TEXT,
  template_id TEXT NOT NULL CHECK(template_id IN ('sahara','atlas','oasis','prime','souk','reel','noir','lumen','atelier','pulse','bloom')),
  locale TEXT NOT NULL CHECK(locale IN ('ar','fr','en')),
  artifact_json TEXT NOT NULL,
  artifact_digest TEXT NOT NULL,
  request_digest TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(storefront_id) REFERENCES storefront(storefront_id) ON DELETE CASCADE,
  FOREIGN KEY(parent_release_id) REFERENCES storefront_release(release_id)
);

CREATE TRIGGER IF NOT EXISTS storefront_release_parent_guard
BEFORE INSERT ON storefront_release
BEGIN
  SELECT CASE
    WHEN (SELECT active_release_id FROM storefront WHERE storefront_id = NEW.storefront_id)
         IS NOT NEW.parent_release_id
    THEN RAISE(ABORT, 'stale_release_parent')
  END;
END;

CREATE TRIGGER IF NOT EXISTS storefront_release_activate
AFTER INSERT ON storefront_release
BEGIN
  UPDATE storefront
     SET active_release_id = NEW.release_id,
         state = 'active',
         updated_at = CURRENT_TIMESTAMP
   WHERE storefront_id = NEW.storefront_id;
END;

CREATE TABLE IF NOT EXISTS storefront_allocation (
  release_id TEXT NOT NULL,
  item_key TEXT NOT NULL,
  unit_price_dzd INTEGER NOT NULL CHECK(unit_price_dzd >= 0),
  delegated_quantity INTEGER NOT NULL CHECK(delegated_quantity >= 0),
  remaining_quantity INTEGER NOT NULL CHECK(remaining_quantity >= 0),
  -- Quantity offers: canonical JSON [{"q":2,"t":5500}], NULL = none. LAST on purpose: migration 0005 adds it with ALTER TABLE ADD COLUMN.
  offers_json TEXT,
  PRIMARY KEY(release_id, item_key),
  FOREIGN KEY(release_id) REFERENCES storefront_release(release_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS storefront_allocation_retirement (
  operation_id TEXT NOT NULL,
  storefront_id TEXT NOT NULL,
  source_release_id TEXT NOT NULL,
  item_key TEXT NOT NULL,
  retired_quantity INTEGER NOT NULL CHECK(retired_quantity > 0),
  reason TEXT NOT NULL CHECK(reason IN ('publish','rollback','pause')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(operation_id, item_key),
  FOREIGN KEY(storefront_id) REFERENCES storefront(storefront_id) ON DELETE CASCADE,
  FOREIGN KEY(source_release_id) REFERENCES storefront_release(release_id)
);

CREATE TABLE IF NOT EXISTS storefront_pause_operation (
  operation_id TEXT PRIMARY KEY NOT NULL,
  storefront_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  source_release_id TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(storefront_id) REFERENCES storefront(storefront_id) ON DELETE CASCADE,
  FOREIGN KEY(source_release_id) REFERENCES storefront_release(release_id)
);

CREATE TABLE IF NOT EXISTS storefront_shipping_rule (
  release_id TEXT NOT NULL,
  wilaya_code TEXT NOT NULL,
  delivery_mode TEXT NOT NULL CHECK(delivery_mode IN ('home','desk')),
  fee_dzd INTEGER NOT NULL CHECK(fee_dzd >= 0),
  PRIMARY KEY(release_id, wilaya_code, delivery_mode),
  FOREIGN KEY(release_id) REFERENCES storefront_release(release_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS storefront_receipt (
  relay_sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_id TEXT UNIQUE NOT NULL,
  storefront_id TEXT NOT NULL,
  release_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_digest TEXT NOT NULL,
  encrypted_customer TEXT NOT NULL,
  wrapped_customer_key TEXT NOT NULL,
  wilaya_code TEXT NOT NULL,
  delivery_mode TEXT NOT NULL,
  subtotal_dzd INTEGER NOT NULL,
  discount_dzd INTEGER NOT NULL DEFAULT 0 CHECK(discount_dzd >= 0),
  shipping_dzd INTEGER NOT NULL,
  total_dzd INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'received' CHECK(state IN ('received','imported','rejected','reconciled')),
  canonical_order_ref TEXT,
  result_digest TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TEXT,
  FOREIGN KEY(storefront_id) REFERENCES storefront(storefront_id) ON DELETE CASCADE,
  FOREIGN KEY(release_id) REFERENCES storefront_release(release_id),
  UNIQUE(storefront_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS storefront_receipt_poll_idx
  ON storefront_receipt(storefront_id, relay_sequence, state);

CREATE TABLE IF NOT EXISTS storefront_receipt_line (
  receipt_id TEXT NOT NULL,
  release_id TEXT NOT NULL,
  item_key TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK(quantity > 0),
  unit_price_dzd INTEGER NOT NULL CHECK(unit_price_dzd >= 0),
  PRIMARY KEY(receipt_id, item_key),
  FOREIGN KEY(receipt_id) REFERENCES storefront_receipt(receipt_id) ON DELETE CASCADE,
  FOREIGN KEY(release_id, item_key) REFERENCES storefront_allocation(release_id, item_key)
);

CREATE TRIGGER IF NOT EXISTS storefront_receipt_allocation_guard
BEFORE INSERT ON storefront_receipt_line
BEGIN
  SELECT CASE
    WHEN COALESCE((
      SELECT remaining_quantity
        FROM storefront_allocation
       WHERE release_id = NEW.release_id AND item_key = NEW.item_key
    ), -1) < NEW.quantity
    THEN RAISE(ABORT, 'allocation_exhausted')
  END;
END;

CREATE TRIGGER IF NOT EXISTS storefront_receipt_allocation_decrement
AFTER INSERT ON storefront_receipt_line
BEGIN
  UPDATE storefront_allocation
     SET remaining_quantity = remaining_quantity - NEW.quantity
   WHERE release_id = NEW.release_id AND item_key = NEW.item_key;
END;

-- A rejected receipt consumed units on insert. Restore them once, only on the
-- received -> rejected transition, so a later delegation can sell them again.
CREATE TRIGGER IF NOT EXISTS storefront_receipt_allocation_restore
AFTER UPDATE OF state ON storefront_receipt
WHEN NEW.state = 'rejected' AND OLD.state = 'received'
BEGIN
  UPDATE storefront_allocation
     SET remaining_quantity = remaining_quantity + (
       SELECT line.quantity
         FROM storefront_receipt_line line
        WHERE line.receipt_id = NEW.receipt_id
          AND line.release_id = storefront_allocation.release_id
          AND line.item_key = storefront_allocation.item_key
     )
   WHERE release_id = NEW.release_id
     AND item_key IN (
       SELECT line.item_key
         FROM storefront_receipt_line line
        WHERE line.receipt_id = NEW.receipt_id
          AND line.release_id = NEW.release_id
     );
END;

-- Hosted product photos: one row per stored size. The bytes live in R2; this ledger enforces the quotas.
CREATE TABLE IF NOT EXISTS storefront_media (
  storefront_id TEXT NOT NULL,
  hash TEXT NOT NULL,
  width INTEGER NOT NULL CHECK(width IN (640, 1280)),
  bytes INTEGER NOT NULL CHECK(bytes > 0),
  sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(storefront_id, hash, width),
  FOREIGN KEY(storefront_id) REFERENCES storefront(storefront_id) ON DELETE CASCADE
);

-- Hot-path indexes & O(1) global media byte counter (migration 0008).
CREATE INDEX IF NOT EXISTS storefront_receipt_open_idx
  ON storefront_receipt(storefront_id, created_at)
  WHERE state = 'received';

CREATE INDEX IF NOT EXISTS storefront_release_order_idx
  ON storefront_release(storefront_id, created_at DESC);

CREATE TABLE IF NOT EXISTS storefront_media_totals (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  total_bytes INTEGER NOT NULL DEFAULT 0 CHECK(total_bytes >= 0)
);

INSERT OR IGNORE INTO storefront_media_totals (id, total_bytes) VALUES (1, 0);

CREATE TRIGGER IF NOT EXISTS storefront_media_totals_after_insert
AFTER INSERT ON storefront_media
BEGIN
  UPDATE storefront_media_totals
     SET total_bytes = total_bytes + NEW.bytes
   WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS storefront_media_totals_after_delete
AFTER DELETE ON storefront_media
BEGIN
  UPDATE storefront_media_totals
     SET total_bytes = MAX(0, total_bytes - OLD.bytes)
   WHERE id = 1;
END;
