-- Hot-path D1 index for scheduled terminal command pruning (P1-23 / P2-CP).
CREATE INDEX IF NOT EXISTS connected_command_prune_idx
  ON connected_command(state, completed_at);
