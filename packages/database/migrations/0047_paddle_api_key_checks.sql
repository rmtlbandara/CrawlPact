-- RISK-060 follow-up (2026-12-08): the live Paddle server API key expired on
-- 2026-10-24 and nothing noticed for six weeks. This table holds the daily
-- self-check the Worker runs with its own PADDLE_API_KEY
-- (apps/web/src/lib/billing/paddle-key-health.ts): whether Paddle accepted the
-- key, which required permissions it lacks, and the key's own status, expiry
-- and secret-scanning exposure date, as Paddle reports them for the key itself.
--
-- Never stores the key or any part of its secret. api_key_id is the public
-- `apikey_...` identifier that the Paddle dashboard and API already show.
--
-- operational-alerts.ts reads the latest row to open deduplicated internal
-- alerts. Rows older than 90 days are pruned by the check job itself.
CREATE TABLE paddle_api_key_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  checked_at TEXT NOT NULL,
  environment TEXT NOT NULL,
  ok INTEGER NOT NULL,
  http_status INTEGER,
  error_code TEXT,
  account_id TEXT,
  api_key_id TEXT,
  key_status TEXT,
  expires_at TEXT,
  exposed_at TEXT,
  missing_permissions TEXT NOT NULL DEFAULT '[]'
);

CREATE INDEX idx_paddle_api_key_checks_checked_at ON paddle_api_key_checks (checked_at);
