-- Hot-path D1 indexes & O(1) global media byte counter (P1-23 / P2-CP).
CREATE INDEX IF NOT EXISTS storefront_receipt_open_idx
  ON storefront_receipt(storefront_id, created_at)
  WHERE state = 'received';

CREATE INDEX IF NOT EXISTS storefront_release_order_idx
  ON storefront_release(storefront_id, created_at DESC);

CREATE TABLE IF NOT EXISTS storefront_media_totals (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  total_bytes INTEGER NOT NULL DEFAULT 0 CHECK(total_bytes >= 0)
);

INSERT OR IGNORE INTO storefront_media_totals (id, total_bytes)
VALUES (1, COALESCE((SELECT SUM(bytes) FROM storefront_media), 0));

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
