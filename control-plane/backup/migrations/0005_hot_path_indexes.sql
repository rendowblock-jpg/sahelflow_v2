-- Hot-path D1 index for scheduled abandoned-upload and deletion maintenance (P1-23 / P2-CP).
CREATE INDEX IF NOT EXISTS cloud_backup_state_created_idx
  ON cloud_backup(state, created_at);
