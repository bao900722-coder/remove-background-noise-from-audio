-- 0002_contact_and_events — the contact inbox and the measurement record.
-- Schema as the platform's owner-accounts contract states: the owner's Studio
-- inbox reads shipsite_contact_messages from production (id "msg_" + 16 hex,
-- payload JSON with name/email/message), and shipsite_events keeps the site's
-- measurement record (id "evt_" + 16 hex). The 90-day cleanup of old event rows
-- is a separate, explicit step — never part of this add-only migration.
CREATE TABLE IF NOT EXISTS shipsite_contact_messages (id TEXT PRIMARY KEY, path TEXT, payload TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS shipsite_events (id TEXT PRIMARY KEY, name TEXT, path TEXT, props TEXT, occurred_at TEXT, sid TEXT);
CREATE INDEX IF NOT EXISTS idx_se_occurred ON shipsite_events (occurred_at);
CREATE INDEX IF NOT EXISTS idx_cm_created ON shipsite_contact_messages (created_at);
