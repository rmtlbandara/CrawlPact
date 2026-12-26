-- History archive (storage expansion, docs/operations/STORAGE_EXPANSION_RUNBOOK.md, ADR-0014).
-- Moves old, immutable scan evidence from D1 to a private R2 bucket. One object holds one kind of
-- evidence for one domain and one calendar month. The manifest row is written in the same
-- transaction that removes the D1 rows, after the stored object was read back and its checksum
-- matched. Nothing moves until history_archive_mode is set to 'archive'.
CREATE TABLE history_archives (
  id TEXT PRIMARY KEY,
  domain_id TEXT NOT NULL REFERENCES domains (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('resources', 'verifications')),
  period TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  sha256 TEXT NOT NULL,
  byte_length INTEGER NOT NULL,
  row_count INTEGER NOT NULL,
  last_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (domain_id, kind, period)
);

-- NULL means the scan's evidence is in scan_resources, as it always was.
ALTER TABLE scans ADD COLUMN archive_id TEXT REFERENCES history_archives (id) ON DELETE SET NULL;
CREATE INDEX idx_scans_archive_id ON scans (archive_id) WHERE archive_id IS NOT NULL;

-- Objects seen in the bucket with no manifest row. They are deleted 30 days later, the length of
-- D1 Time Travel, so a database restore never points at an object that is already gone.
CREATE TABLE history_archive_orphans (
  object_key TEXT PRIMARY KEY,
  found_at TEXT NOT NULL
);

INSERT OR IGNORE INTO runtime_configuration (key, value, value_type, description, min_value, max_value, updated_at) VALUES
  ('history_archive_mode', 'off', 'string', 'Old scan evidence in object storage. off = nothing moves and archived reports stay readable. archive = move evidence older than about 120 days. restore = move it back into the database, needed before rolling back to a Worker older than migration 0058.', NULL, NULL, '2026-12-26T00:00:00.000Z'),
  ('history_archive_batch', '40', 'integer', 'Most site-months moved in one hourly run, in either direction.', 1, 200, '2026-12-26T00:00:00.000Z');
