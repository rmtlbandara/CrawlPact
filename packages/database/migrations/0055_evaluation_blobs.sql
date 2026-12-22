-- Migration 0055: shared evaluation records (storage plan, 2026-12-22).
--
-- After migration 0054, a scan's crawler results (~24 rows plus three indexes)
-- and findings are most of what it adds to D1: about 13 of its ~19 KB. Most
-- scans of a saved domain evaluate to exactly the same results as the one
-- before it (130 production scans on 2026-12-22 held 30 distinct
-- evaluations). New scans store their evaluation once per distinct content
-- here and reference it from `scans.evaluation_hash`.
--
-- Every scan still runs a full evaluation. Only identical stored output is
-- shared, and the key covers the ruleset version, registry version and preset
-- as well as the results, so a changed ruleset always gets its own record even
-- when the website files are identical. Each scan keeps its own row, timestamps,
-- status, score and per-scan ids; the views below rebuild the per-scan rows
-- exactly as `scan_crawler_results` and `findings` held them.
--
-- `crawler_results` is a JSON array of [crawler_id, result, matched_rule,
-- matched_line_number]. `robots_source` is 1 when the scan's crawler results
-- cite its robots.txt resource row (`<scan id>_robots_txt`). `findings` is a
-- JSON array of objects carrying every findings column except the per-scan id,
-- scan_id and created_at. A finding's created_at comes from
-- `scans.evaluated_at`, recorded per scan at the moment the findings rows used
-- to be stamped, so time-window counts are unchanged.
--
-- A scan whose evaluation would exceed a conservative size cap (D1 limits a row
-- to 2,000,000 bytes) keeps writing per-scan rows with no evaluation_hash. Each
-- view reads a scan's blob only while that scan has no rows in the matching
-- table, so a rollback that copies rows back can run while reads continue and
-- never returns a row twice.
--
-- Rows written before this migration stay in the two tables and are read
-- through the same views, so nothing needs backfilling. Rolling the Worker back
-- past this migration needs the rehydration SQL in
-- docs/operations/DISASTER_RECOVERY_RUNBOOK.md first.
CREATE TABLE evaluation_blobs (
  hash TEXT PRIMARY KEY NOT NULL CHECK (length(hash) = 64),
  robots_source INTEGER NOT NULL CHECK (robots_source IN (0, 1)),
  crawler_results TEXT NOT NULL CHECK (json_valid(crawler_results) AND json_type(crawler_results) = 'array'),
  findings TEXT NOT NULL CHECK (json_valid(findings) AND json_type(findings) = 'array'),
  byte_length INTEGER NOT NULL CHECK (byte_length >= 0),
  created_at TEXT NOT NULL
);

ALTER TABLE scans ADD COLUMN evaluation_hash TEXT REFERENCES evaluation_blobs (hash);

ALTER TABLE scans ADD COLUMN evaluated_at TEXT;

CREATE INDEX idx_scans_evaluation_hash ON scans (evaluation_hash) WHERE evaluation_hash IS NOT NULL;

CREATE VIEW scan_crawler_results_all AS
  SELECT id, scan_id, crawler_id, result, matched_rule, matched_line_number,
    evaluation_explanation, source_resource_id
  FROM scan_crawler_results
  UNION ALL
  SELECT s.id || '_' || json_extract(j.value, '$[0]'), s.id,
    json_extract(j.value, '$[0]'), json_extract(j.value, '$[1]'),
    json_extract(j.value, '$[2]'), json_extract(j.value, '$[3]'),
    NULL, CASE WHEN b.robots_source = 1 THEN s.id || '_robots_txt' END
  FROM scans s
  JOIN evaluation_blobs b ON b.hash = s.evaluation_hash
  JOIN json_each(b.crawler_results) j
  WHERE NOT EXISTS (SELECT 1 FROM scan_crawler_results r WHERE r.scan_id = s.id);

CREATE VIEW findings_all AS
  SELECT id, scan_id, finding_code, severity, category, title, summary, evidence,
    affected_crawler_id, business_impact, recommended_action, confidence, source_url,
    ruleset_version_id, created_at, fingerprint
  FROM findings
  UNION ALL
  SELECT s.id || '_finding_' || j.key, s.id,
    json_extract(j.value, '$.code'), json_extract(j.value, '$.severity'),
    json_extract(j.value, '$.category'), json_extract(j.value, '$.title'),
    json_extract(j.value, '$.summary'), json_extract(j.value, '$.evidence'),
    json_extract(j.value, '$.affectedCrawlerId'), json_extract(j.value, '$.businessImpact'),
    json_extract(j.value, '$.recommendedAction'), json_extract(j.value, '$.confidence'),
    json_extract(j.value, '$.sourceUrl'), json_extract(j.value, '$.rulesetVersionId'),
    coalesce(s.evaluated_at, s.completed_at, s.started_at),
    json_extract(j.value, '$.fingerprint')
  FROM scans s
  JOIN evaluation_blobs b ON b.hash = s.evaluation_hash
  JOIN json_each(b.findings) j
  WHERE NOT EXISTS (SELECT 1 FROM findings f WHERE f.scan_id = s.id);
