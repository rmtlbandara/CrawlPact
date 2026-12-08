-- December 2026 four-feature amendment (docs/product/SRS_AMENDMENT_2026_12_POLICY_WORKFLOWS.md,
-- ADR-0016): Content Signals v2 / RFC 9309 matching fixes (ruleset 2026.12.1), the AI Policy
-- Scenario Lab, Smart Policy Fix Packs, and Policy Baseline & Verify.
--
-- Forward-only and additive. Every new table is owned by a user (ON DELETE CASCADE from users,
-- so account deletion leaves no orphans) and references scans with ON DELETE SET NULL, so the
-- existing scan-retention purge never fails on, or is blocked by, a scenario, fix pack or
-- baseline. Old code ignores every new table and column, so a Worker rollback to the previous
-- version is compatible with this schema.

-- 1. New plan entitlements (approved matrix: docs/billing/APPROVED_PRICING_AND_ENTITLEMENT_MATRIX.md).
-- Defaults are fail-closed (0) so a plan row without values grants nothing.
ALTER TABLE plans ADD COLUMN scenario_evaluations_per_month INTEGER NOT NULL DEFAULT 0;
ALTER TABLE plans ADD COLUMN scenario_paths_per_run INTEGER NOT NULL DEFAULT 1;
ALTER TABLE plans ADD COLUMN saved_scenarios_limit INTEGER NOT NULL DEFAULT 0;
ALTER TABLE plans ADD COLUMN baseline_revisions_retained INTEGER NOT NULL DEFAULT 0;

UPDATE plans SET scenario_evaluations_per_month = 15, scenario_paths_per_run = 3,
  saved_scenarios_limit = 1, baseline_revisions_retained = 0 WHERE id = 'free';
UPDATE plans SET scenario_evaluations_per_month = 75, scenario_paths_per_run = 10,
  saved_scenarios_limit = 15, baseline_revisions_retained = 3 WHERE id = 'solo';
UPDATE plans SET scenario_evaluations_per_month = 300, scenario_paths_per_run = 25,
  saved_scenarios_limit = 100, baseline_revisions_retained = 5 WHERE id = 'pro';
UPDATE plans SET scenario_evaluations_per_month = 1200, scenario_paths_per_run = 50,
  saved_scenarios_limit = 500, baseline_revisions_retained = 10 WHERE id = 'agency';

-- 2. Ruleset 2026.12.1: RFC 9309 matching fixes (an empty Allow/Disallow matches nothing;
-- percent-encoding normalisation) and per-crawler Content Signals resolution. Keyed in code by
-- packages/policy/src/ruleset.ts, so scans recorded under 2026.10.1 replay with their original
-- semantics. Same guard as 0045: acts only where the October ruleset exists (Preview,
-- Production); fresh databases get rulesets from seed/reference-data.sql.
INSERT INTO ruleset_versions (id, version_label, description, published_by_user_id, published_at, is_active, created_at)
SELECT
  'rules_2026_12_1',
  '2026.12.1',
  'RFC 9309 path matching: an empty Allow or Disallow value matches nothing, and paths and patterns are percent-encoding-normalised before comparison. Bounded, non-regex wildcard matching. Content Signals resolved per crawler token with an explicit ambiguous scope. Scoring and findings otherwise unchanged from 2026.10.1.',
  NULL,
  '2026-12-08T00:00:00.000Z',
  0,
  '2026-12-08T00:00:00.000Z'
WHERE EXISTS (SELECT 1 FROM ruleset_versions WHERE id = 'rules_2026_10_1')
  AND NOT EXISTS (SELECT 1 FROM ruleset_versions WHERE id = 'rules_2026_12_1');

UPDATE ruleset_versions SET is_active = 0
WHERE id = 'rules_2026_10_1' AND is_active = 1
  AND EXISTS (SELECT 1 FROM ruleset_versions WHERE id = 'rules_2026_12_1');

UPDATE ruleset_versions SET is_active = 1
WHERE id = 'rules_2026_12_1'
  AND NOT EXISTS (SELECT 1 FROM ruleset_versions WHERE is_active = 1);

-- 3. Saved scenarios (Scenario Lab). current_text NULL = unknown/unavailable baseline.
CREATE TABLE policy_scenarios (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  domain_id TEXT REFERENCES domains (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  preset TEXT NOT NULL CHECK (
    preset IN ('maximum_ai_visibility', 'allow_search_block_training', 'publisher_protection', 'block_known_ai_crawlers')
  ),
  source_kind TEXT NOT NULL CHECK (source_kind IN ('pasted', 'scan_snapshot', 'illustration')),
  source_scan_id TEXT REFERENCES scans (id) ON DELETE SET NULL,
  current_text TEXT,
  current_hash TEXT,
  candidate_text TEXT NOT NULL,
  candidate_hash TEXT NOT NULL,
  candidate_header TEXT,
  paths_json TEXT NOT NULL,
  registry_version_id TEXT NOT NULL REFERENCES registry_versions (id),
  ruleset_version_id TEXT NOT NULL REFERENCES ruleset_versions (id),
  input_hash TEXT NOT NULL,
  summary_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_policy_scenarios_user ON policy_scenarios (user_id, updated_at);
CREATE INDEX idx_policy_scenarios_domain ON policy_scenarios (domain_id);

-- 4. Authenticated evaluation ledger: one row per distinct, idempotency-keyed evaluation.
-- Reserved before processing, finalized on success, released on internal failure. A reservation
-- older than the stale window (code: scenario-quota.ts) stops counting, which bounds recovery
-- from a crashed request.
CREATE TABLE scenario_usage (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  period TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('evaluation', 'fix_pack')),
  status TEXT NOT NULL CHECK (status IN ('reserved', 'finalized', 'released')),
  created_at TEXT NOT NULL,
  finalized_at TEXT
);
CREATE UNIQUE INDEX idx_scenario_usage_key ON scenario_usage (user_id, idempotency_key);
CREATE INDEX idx_scenario_usage_period ON scenario_usage (user_id, period, status);
CREATE INDEX idx_scenario_usage_created ON scenario_usage (created_at);

-- 5. Opt-in, expiring, revocable scenario shares. Only the SHA-256 of the token is stored.
CREATE TABLE scenario_shares (
  id TEXT PRIMARY KEY,
  scenario_id TEXT NOT NULL REFERENCES policy_scenarios (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_scenario_shares_scenario ON scenario_shares (scenario_id);
CREATE INDEX idx_scenario_shares_expires ON scenario_shares (expires_at);

-- 6. Versioned, owner-bound Fix Packs.
CREATE TABLE policy_fix_packs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  domain_id TEXT REFERENCES domains (id) ON DELETE CASCADE,
  scenario_id TEXT REFERENCES policy_scenarios (id) ON DELETE SET NULL,
  source_scan_id TEXT REFERENCES scans (id) ON DELETE SET NULL,
  version INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (
    state IN ('draft', 'validated_in_simulation', 'needs_manual_review', 'rejected_unsafe')
  ),
  preset TEXT NOT NULL,
  source_hash TEXT,
  registry_version_id TEXT NOT NULL REFERENCES registry_versions (id),
  ruleset_version_id TEXT NOT NULL REFERENCES ruleset_versions (id),
  pack_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_policy_fix_packs_domain ON policy_fix_packs (domain_id, created_at);
CREATE INDEX idx_policy_fix_packs_user ON policy_fix_packs (user_id, created_at);

-- 7. User-approved intent baselines. Exactly one active baseline per domain (partial unique
-- index). Superseded rows are prior versions; beyond the plan's retained count their payload is
-- pruned to approval metadata only (payload_pruned = 1).
CREATE TABLE policy_baselines (
  id TEXT PRIMARY KEY,
  domain_id TEXT NOT NULL REFERENCES domains (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'superseded', 'retired')),
  preset TEXT NOT NULL,
  paths_json TEXT NOT NULL,
  expectations_json TEXT NOT NULL,
  reference_kind TEXT NOT NULL CHECK (reference_kind IN ('fix_pack', 'observed_scan', 'scenario')),
  reference_id TEXT,
  reference_scan_id TEXT REFERENCES scans (id) ON DELETE SET NULL,
  reference_robots_hash TEXT,
  registry_version_id TEXT NOT NULL REFERENCES registry_versions (id),
  ruleset_version_id TEXT NOT NULL REFERENCES ruleset_versions (id),
  approved_by_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  approved_at TEXT NOT NULL,
  approval_reason TEXT,
  payload_pruned INTEGER NOT NULL DEFAULT 0,
  superseded_at TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_policy_baselines_one_active ON policy_baselines (domain_id) WHERE status = 'active';
CREATE UNIQUE INDEX idx_policy_baselines_version ON policy_baselines (domain_id, version);
CREATE INDEX idx_policy_baselines_user ON policy_baselines (user_id);

-- 8. Baseline verification outcomes (manual Verify live, scheduled monitoring, replacement).
CREATE TABLE baseline_verifications (
  id TEXT PRIMARY KEY,
  baseline_id TEXT NOT NULL REFERENCES policy_baselines (id) ON DELETE CASCADE,
  domain_id TEXT NOT NULL REFERENCES domains (id) ON DELETE CASCADE,
  scan_id TEXT REFERENCES scans (id) ON DELETE SET NULL,
  trigger TEXT NOT NULL CHECK (trigger IN ('manual', 'scheduled', 'baseline_replaced')),
  outcome TEXT NOT NULL CHECK (
    outcome IN ('match', 'not_yet_matching', 'website_regression', 'user_approved_replacement',
      'registry_only_change', 'ruleset_only_change', 'mixed_change', 'inconclusive')
  ),
  observed_robots_hash TEXT,
  registry_version_id TEXT,
  ruleset_version_id TEXT,
  details_json TEXT NOT NULL,
  notified_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_baseline_verifications_domain ON baseline_verifications (domain_id, created_at);
CREATE INDEX idx_baseline_verifications_baseline ON baseline_verifications (baseline_id, created_at);
CREATE INDEX idx_baseline_verifications_created ON baseline_verifications (created_at);

-- 9. Runtime feature flags. The code's fallback is "enabled" / 3, so these rows exist to make
-- the switches visible and editable in Super Admin (runtime configuration) — setting a flag to
-- 'false' disables that capability without a redeploy (docs/operations/POLICY_WORKFLOWS_RUNBOOK.md).
INSERT OR IGNORE INTO runtime_configuration (key, value, value_type, description, min_value, max_value, updated_at) VALUES
  ('feature_scenario_lab_enabled', 'true', 'boolean', 'Scenario Lab simulations (public and in-app). false = endpoints return FEATURE_DISABLED.', NULL, NULL, '2026-12-08T00:00:00.000Z'),
  ('feature_fix_packs_enabled', 'true', 'boolean', 'Smart Policy Fix Pack generation. false = endpoints return FEATURE_DISABLED, saved packs stay readable.', NULL, NULL, '2026-12-08T00:00:00.000Z'),
  ('feature_policy_baselines_enabled', 'true', 'boolean', 'Policy Baseline approval, Verify live and baseline-aware monitoring. false = new approvals/verifications are refused, existing baselines stay readable.', NULL, NULL, '2026-12-08T00:00:00.000Z'),
  ('scenario_anonymous_daily_limit', '3', 'integer', 'Unsaved anonymous Scenario Lab runs per network per UTC day.', 0, 50, '2026-12-08T00:00:00.000Z');
