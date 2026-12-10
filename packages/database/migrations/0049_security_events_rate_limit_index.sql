-- Production incident 2026-12-10: the shared rate-limit check
-- (apps/web/src/lib/auth/rate-limit.ts `isRateLimited`) runs
--   SELECT id FROM security_events
--   WHERE event_type = ? AND ip_hash = ? AND created_at >= ? [AND target = ?]
-- on every rate-limited request (RUM beacons, Scenario Lab, policy export, auth, admin actions).
-- The only usable indexes were the single-column event_type and created_at indexes (0007/0015).
-- Almost every row is event_type = 'rate_limit', so SQLite walked the whole rate-limit history
-- on each check: about 8,500 rows per call, 853 calls = 7.25M of the 7.31M D1 rows read that day.
-- That passed the account's daily D1 read limit and every database-backed route returned 500
-- until the daily reset.
--
-- This composite index starts with the two equality columns that identify one caller, then
-- target (the per-feature scope), then created_at for the window. A check now reads only that
-- caller's own recent rows. The query also stops at `max` rows (rate-limit.ts).
-- Additive and forward-only: no data change.
CREATE INDEX IF NOT EXISTS idx_security_events_rate_limit
  ON security_events (ip_hash, event_type, target, created_at);
