-- Draft SQL for the separate private Diagnostics store; do not apply on deploy.
CREATE TABLE IF NOT EXISTS sentinel_diagnostic_grants (
  token_sha256 TEXT PRIMARY KEY CHECK(length(token_sha256) = 64),
  installation TEXT NOT NULL UNIQUE,
  consented_at INTEGER,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);
CREATE TABLE IF NOT EXISTS sentinel_diagnostic_inbox (
  installation TEXT NOT NULL,
  event_hash TEXT NOT NULL CHECK(length(event_hash) = 64),
  received_at INTEGER NOT NULL,
  payload TEXT NOT NULL CHECK(length(payload) <= 2048),
  PRIMARY KEY (installation, event_hash)
);
CREATE INDEX IF NOT EXISTS sentinel_diagnostic_rate
  ON sentinel_diagnostic_inbox(installation, received_at);
