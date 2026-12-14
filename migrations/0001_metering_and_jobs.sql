-- 0001_metering_and_jobs — the paid cloud lane's metering tables.
-- Applied verbatim from the approved backend contract
-- (.shipsite/plan/backend-contract.md, migrations[0].sql).
CREATE TABLE IF NOT EXISTS usage_allowances (id INTEGER PRIMARY KEY AUTOINCREMENT, visitor_id TEXT, account_id TEXT, period TEXT NOT NULL, minutes_used INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_ua_visitor ON usage_allowances (visitor_id, period);
CREATE INDEX IF NOT EXISTS idx_ua_account ON usage_allowances (account_id, period);
CREATE TABLE IF NOT EXISTS cloud_jobs (id TEXT PRIMARY KEY, account_id TEXT NOT NULL, visitor_id TEXT, file_key TEXT NOT NULL, duration_seconds INTEGER NOT NULL, minutes_charged INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'processing', result_key TEXT, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_cj_account ON cloud_jobs (account_id, created_at);
