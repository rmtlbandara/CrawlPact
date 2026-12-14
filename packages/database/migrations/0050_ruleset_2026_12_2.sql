-- Ruleset 2026.12.2: RFC 9309 robots.txt HTTP status handling, sitemap neutrality, the
-- Apple-documented Applebot -> Googlebot fallback, and `$` in rule specificity. Corrects the
-- defects found by the 2026-12-14 ruleset review (D1-D4).
--
-- Behaviour is keyed to the scan's own ruleset id in code (packages/policy/src/ruleset.ts:
-- robotsSemantics "rfc9309_2026_12b", robotsHttpStatusSemantics, sitemapAbsenceNeutral), so
-- every scan already recorded under rules_2026_07_2, rules_2026_10_1 or rules_2026_12_1 keeps
-- its original interpretation, and rolling back with rollbackRulesetVersion
-- (docs/operations/RUNBOOK.md) restores 2026.12.1 behaviour for new scans. This migration only
-- publishes the new release and makes it active.
--
-- Same guard as 0045/0046: it acts only where rules_2026_12_1 already exists (Preview,
-- Production). Fresh databases get their rulesets from seed/reference-data.sql, and the
-- integration test harness inserts its own fixture ruleset after migrations, so neither may be
-- given an active ruleset here (the single-active partial index would reject theirs).
INSERT INTO ruleset_versions (id, version_label, description, published_by_user_id, published_at, is_active, created_at)
SELECT
  'rules_2026_12_2',
  '2026.12.2',
  'RFC 9309 robots.txt status handling: a 4xx response other than 429 means there is no robots.txt file, so the audit is scored against an empty policy and the error page is never parsed, scored or used for the proposed file. A 429 is treated like a 5xx (incomplete, unscored). A missing default /sitemap.xml no longer costs points. Only a sitemap declared in robots.txt that cannot be retrieved or is not a sitemap, or a /sitemap.xml that returns a page that is not a sitemap, does. Applebot follows a Googlebot group when no group names Applebot, as Apple documents (support.apple.com/en-us/119829). A trailing $ counts toward rule specificity, as in Google''s parser. Otherwise unchanged from 2026.12.1.',
  NULL,
  '2026-12-14T00:00:00.000Z',
  0,
  '2026-12-14T00:00:00.000Z'
WHERE EXISTS (SELECT 1 FROM ruleset_versions WHERE id = 'rules_2026_12_1')
  AND NOT EXISTS (SELECT 1 FROM ruleset_versions WHERE id = 'rules_2026_12_2');

UPDATE ruleset_versions SET is_active = 0
WHERE id = 'rules_2026_12_1' AND is_active = 1
  AND EXISTS (SELECT 1 FROM ruleset_versions WHERE id = 'rules_2026_12_2');

UPDATE ruleset_versions SET is_active = 1
WHERE id = 'rules_2026_12_2'
  AND NOT EXISTS (SELECT 1 FROM ruleset_versions WHERE is_active = 1);
