-- Live parking schema. Safe to run more than once.
-- parking_lots matches the table that already exists in production, so that table is reused as it is.
CREATE TABLE IF NOT EXISTS parking_lots (
  id TEXT PRIMARY KEY,
  data_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_parking_updated ON parking_lots(updated_at);

-- Uploaded photos, kept out of the lot record so live updates stay small.
CREATE TABLE IF NOT EXISTS parking_photos (
  id TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  data_base64 TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- Two-wheeler street list (edited in the same admin tab) and the seed marker.
CREATE TABLE IF NOT EXISTS site_data (
  key TEXT PRIMARY KEY,
  data_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT NOT NULL DEFAULT 'migration'
);

CREATE TABLE IF NOT EXISTS admin_users (
  username TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  salt TEXT NOT NULL,
  hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  invited_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS parking_admin_sessions (
  token_hash TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  credential TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_parking_admin_sessions_expiry ON parking_admin_sessions(expires_at);

CREATE TABLE IF NOT EXISTS login_attempts (
  client TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  actor TEXT NOT NULL,
  role TEXT NOT NULL,
  section TEXT NOT NULL,
  item_name TEXT NOT NULL,
  action TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  before_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_log(actor, id);
