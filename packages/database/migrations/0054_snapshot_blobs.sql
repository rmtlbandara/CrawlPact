-- Store each distinct scan-resource snapshot once (storage plan, 2026-12-22).
-- Production on 2026-12-22 held 976 snapshot rows with only 103 distinct contents
-- (5.92 MB stored, 0.65 MB unique). New scans write the text here keyed by its
-- SHA-256 and point scan_resources.snapshot_hash at it; older rows keep their
-- inline snapshot_text, and readers use whichever is present.
CREATE TABLE snapshot_blobs (
  hash TEXT PRIMARY KEY NOT NULL CHECK (length(hash) = 64),
  text TEXT NOT NULL,
  byte_length INTEGER NOT NULL CHECK (byte_length >= 0),
  created_at TEXT NOT NULL
);

-- The foreign key means a blob that any scan resource still references can never be deleted:
-- the retention job's orphan sweep is the only delete path, and it fails rather than break a report.
ALTER TABLE scan_resources ADD COLUMN snapshot_hash TEXT REFERENCES snapshot_blobs (hash);
CREATE INDEX idx_scan_resources_snapshot_hash ON scan_resources (snapshot_hash)
  WHERE snapshot_hash IS NOT NULL;
