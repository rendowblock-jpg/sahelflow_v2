-- SahelFlow Automatic Error & Crash Telemetry (Cloudflare D1)
-- Stores ONLY privacy-scrubbed error fingerprints, stack traces, and app versions.
-- Never stores customer names, phones, addresses, tokens, or business data.

CREATE TABLE IF NOT EXISTS telemetry_issue (
  fingerprint TEXT PRIMARY KEY NOT NULL,
  layer TEXT NOT NULL CHECK(layer IN ('client', 'server', 'sidecar', 'native', 'worker')),
  error_name TEXT NOT NULL,
  message TEXT NOT NULL,
  route TEXT,
  code TEXT,
  sample_stack TEXT,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  first_version TEXT NOT NULL,
  latest_version TEXT NOT NULL,
  occurrence_count INTEGER NOT NULL DEFAULT 1 CHECK(occurrence_count >= 1),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'resolved', 'ignored')),
  resolved_in_version TEXT
);

CREATE INDEX IF NOT EXISTS idx_telemetry_issue_status_last_seen
  ON telemetry_issue(status, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS telemetry_occurrence (
  id TEXT PRIMARY KEY NOT NULL,
  fingerprint TEXT NOT NULL,
  app_version TEXT NOT NULL,
  platform TEXT NOT NULL,
  installation_hash TEXT,
  locale TEXT,
  extra_json TEXT,
  occurred_at TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(fingerprint) REFERENCES telemetry_issue(fingerprint) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_telemetry_occurrence_fp_time
  ON telemetry_occurrence(fingerprint, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_telemetry_occurrence_received_at
  ON telemetry_occurrence(received_at);

CREATE INDEX IF NOT EXISTS idx_telemetry_issue_last_seen
  ON telemetry_issue(last_seen_at);
