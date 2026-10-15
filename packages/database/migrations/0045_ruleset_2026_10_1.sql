-- Ruleset 2026.10.1: Content Signals read from robots.txt (the form
-- Cloudflare documents), RSL 1.0 validation and discovery, and neutral
-- treatment of optional declarations in the Policy Health Score.
--
-- Behaviour is keyed to the scan's own ruleset id in code
-- (packages/policy/src/ruleset.ts), so every scan already recorded under
-- rules_2026_07_2 keeps its original interpretation, and rolling back with
-- rollbackRulesetVersion (docs/operations/RUNBOOK.md) restores the old
-- behaviour for new scans. This migration only publishes the new release
-- and makes it active.
--
-- It acts only where rules_2026_07_2 already exists (Preview, Production).
-- Fresh databases get their rulesets from seed/reference-data.sql, and the
-- integration test harness inserts its own fixture ruleset after
-- migrations, so neither may be given an active ruleset here (the
-- single-active partial index would reject theirs).
INSERT INTO ruleset_versions (id, version_label, description, published_by_user_id, published_at, is_active, created_at)
SELECT
  'rules_2026_10_1',
  '2026.10.1',
  'Reads Content-Signal lines from robots.txt per User-agent group. Validates RSL against RSL 1.0 with robots.txt License, HTTP Link and HTML discovery. Optional declarations no longer add score when present, and only broken declarations cost points.',
  NULL,
  '2026-10-15T00:00:00.000Z',
  0,
  '2026-10-15T00:00:00.000Z'
WHERE EXISTS (SELECT 1 FROM ruleset_versions WHERE id = 'rules_2026_07_2')
  AND NOT EXISTS (SELECT 1 FROM ruleset_versions WHERE id = 'rules_2026_10_1');

UPDATE ruleset_versions SET is_active = 0
WHERE id = 'rules_2026_07_2' AND is_active = 1
  AND EXISTS (SELECT 1 FROM ruleset_versions WHERE id = 'rules_2026_10_1');

UPDATE ruleset_versions SET is_active = 1
WHERE id = 'rules_2026_10_1'
  AND NOT EXISTS (SELECT 1 FROM ruleset_versions WHERE is_active = 1);
