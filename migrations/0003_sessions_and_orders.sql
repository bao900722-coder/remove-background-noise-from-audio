-- 0003_sessions_and_orders — sign-in sessions and the selling record.
-- shipsite_sessions is the session store the sign-in contract names: the
-- shipsite_session cookie carries the raw token, the row its SHA-256 hex hash.
CREATE TABLE IF NOT EXISTS shipsite_sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  user_sub TEXT NOT NULL,
  user_email TEXT NOT NULL,
  name TEXT,
  picture TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ss_expires ON shipsite_sessions (expires_at);
-- entitlements backs tierOf: the tier an account holds, while it holds it.
CREATE TABLE IF NOT EXISTS entitlements (
  account_id TEXT PRIMARY KEY,
  tier TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  subscription_id TEXT,
  order_id TEXT,
  provider TEXT NOT NULL DEFAULT 'waffo',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
-- shipsite_orders: one row per checkout the Worker starts, updated by the webhook.
CREATE TABLE IF NOT EXISTS shipsite_orders (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'waffo',
  session_id TEXT UNIQUE,
  order_id TEXT,
  subscription_id TEXT,
  tier TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  amount_usd REAL,
  account_id TEXT,
  email TEXT,
  return_to TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_so_account ON shipsite_orders (account_id, created_at);
CREATE INDEX IF NOT EXISTS idx_so_order_id ON shipsite_orders (order_id);
CREATE INDEX IF NOT EXISTS idx_so_sub ON shipsite_orders (subscription_id);
-- applied_events keeps webhook replay protection (provider + event id).
CREATE TABLE IF NOT EXISTS applied_events (
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  applied_at TEXT NOT NULL,
  PRIMARY KEY (provider, event_id)
);
