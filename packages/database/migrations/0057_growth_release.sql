-- Migration 0057: December 2026 growth release (ADR-0014).
--
-- Expand-only: new plan columns have defaults and every other object is new, so the previous
-- Worker keeps running against this schema and no backfill is needed.
--
-- Levels are ordered integers so that combined ownership stays "the strongest value per dimension":
--   log_analysis_level   1 summary, 2 trends, 3 comparisons, 4 client exports
--   client_portal_level  0 none, 1 private reports, 2 basic portal, 3 branded portal
--   guard_level          1 local CLI, 2 CI with live checks, 3 CI and webhooks
ALTER TABLE plans ADD COLUMN important_urls_per_domain INTEGER NOT NULL DEFAULT 1;
ALTER TABLE plans ADD COLUMN peer_comparisons_per_month INTEGER NOT NULL DEFAULT 1;
ALTER TABLE plans ADD COLUMN prospect_audits_per_month INTEGER NOT NULL DEFAULT 0;
ALTER TABLE plans ADD COLUMN report_destinations_limit INTEGER NOT NULL DEFAULT 0;
ALTER TABLE plans ADD COLUMN hosted_pages_limit INTEGER NOT NULL DEFAULT 0;
ALTER TABLE plans ADD COLUMN widgets_limit INTEGER NOT NULL DEFAULT 0;
ALTER TABLE plans ADD COLUMN log_analysis_level INTEGER NOT NULL DEFAULT 1;
ALTER TABLE plans ADD COLUMN client_portal_level INTEGER NOT NULL DEFAULT 0;
ALTER TABLE plans ADD COLUMN guard_level INTEGER NOT NULL DEFAULT 1;
ALTER TABLE plans ADD COLUMN performance_imports_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE plans ADD COLUMN executive_pdf_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE plans ADD COLUMN portfolio_dashboard_enabled INTEGER NOT NULL DEFAULT 0;

UPDATE plans SET important_urls_per_domain=3, peer_comparisons_per_month=3,
  prospect_audits_per_month=5, report_destinations_limit=1, client_portal_level=1,
  performance_imports_enabled=1, executive_pdf_enabled=1
  WHERE id='as231510_1';
UPDATE plans SET important_urls_per_domain=5, peer_comparisons_per_month=10,
  prospect_audits_per_month=20, report_destinations_limit=3, hosted_pages_limit=1,
  log_analysis_level=2, client_portal_level=1, performance_imports_enabled=1,
  executive_pdf_enabled=1, portfolio_dashboard_enabled=1
  WHERE id IN ('as231510_2','solo');
UPDATE plans SET important_urls_per_domain=10, peer_comparisons_per_month=30,
  prospect_audits_per_month=50, report_destinations_limit=10, hosted_pages_limit=3,
  widgets_limit=1, log_analysis_level=3, client_portal_level=2, guard_level=2,
  performance_imports_enabled=1, executive_pdf_enabled=1, portfolio_dashboard_enabled=1
  WHERE id IN ('as231510_3','pro');
UPDATE plans SET important_urls_per_domain=20, peer_comparisons_per_month=75,
  prospect_audits_per_month=150, report_destinations_limit=20, hosted_pages_limit=10,
  widgets_limit=5, log_analysis_level=4, client_portal_level=3, guard_level=3,
  performance_imports_enabled=1, executive_pdf_enabled=1, portfolio_dashboard_enabled=1
  WHERE id IN ('as231510_4','agency');

-- One stored copy of each distinct readiness assessment. Observation times live on the rows that
-- reference it, so an unchanged site adds one small row per scan.
CREATE TABLE readiness_blobs (
  hash TEXT PRIMARY KEY NOT NULL CHECK (length(hash) = 64),
  json TEXT NOT NULL CHECK (json_valid(json)),
  byte_length INTEGER NOT NULL CHECK (byte_length BETWEEN 0 AND 1000000),
  created_at TEXT NOT NULL
);

CREATE TABLE readiness_assessments (
  scan_id TEXT PRIMARY KEY NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
  blob_hash TEXT NOT NULL REFERENCES readiness_blobs(hash),
  model_version TEXT NOT NULL,
  score INTEGER CHECK (score BETWEEN 0 AND 100),
  coverage_percent INTEGER NOT NULL CHECK (coverage_percent BETWEEN 0 AND 100),
  observed_at TEXT NOT NULL
);
CREATE INDEX idx_readiness_blob ON readiness_assessments(blob_hash);

-- What the owner says about a site. Never inferred, and never changes the policy score.
CREATE TABLE domain_profiles (
  domain_id TEXT PRIMARY KEY NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
  search_intent TEXT NOT NULL DEFAULT 'undeclared' CHECK (search_intent IN ('allow','restrict','undeclared')),
  training_intent TEXT NOT NULL DEFAULT 'undeclared' CHECK (training_intent IN ('allow','restrict','undeclared')),
  important_urls TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(important_urls)),
  platform TEXT,
  updated_at TEXT NOT NULL
);

-- Issue lifecycle, separate from scans. A recurrence after a confirmed fix is a new episode.
CREATE TABLE readiness_issues (
  domain_id TEXT NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
  check_id TEXT NOT NULL,
  episode INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('open','inconclusive','resolved')),
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  resolved_at TEXT,
  PRIMARY KEY (domain_id, check_id, episode)
);

-- Monthly work allowances for units other than scenario evaluations (0046 keeps those).
CREATE TABLE feature_usage (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('peer_comparison','prospect_audit')),
  period TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('reserved','finalized','released')),
  result_id TEXT,
  created_at TEXT NOT NULL,
  finalized_at TEXT,
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX idx_feature_usage_period ON feature_usage(user_id, kind, period, status);

CREATE TABLE peer_comparisons (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  domain_id TEXT NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
  peer_origin TEXT NOT NULL,
  target_hash TEXT NOT NULL REFERENCES readiness_blobs(hash),
  peer_hash TEXT NOT NULL REFERENCES readiness_blobs(hash),
  created_at TEXT NOT NULL
);
CREATE INDEX idx_peer_comparisons_user ON peer_comparisons(user_id, created_at);
CREATE INDEX idx_peer_comparisons_target ON peer_comparisons(target_hash);
CREATE INDEX idx_peer_comparisons_peer ON peer_comparisons(peer_hash);

-- Hosted pages and embeddable widgets.
CREATE TABLE prospect_pages (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('hosted','widget')),
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  intro TEXT NOT NULL DEFAULT '',
  provider_name TEXT NOT NULL,
  accent TEXT NOT NULL DEFAULT '#1f4fd8',
  cta_label TEXT,
  cta_url TEXT,
  privacy_url TEXT,
  allowed_origins TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(allowed_origins)),
  collect_contact INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active','paused')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_prospect_pages_user ON prospect_pages(user_id, kind);

CREATE TABLE prospects (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  page_id TEXT REFERENCES prospect_pages(id) ON DELETE SET NULL,
  origin TEXT NOT NULL,
  label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','qualified','won','lost')),
  notes TEXT NOT NULL DEFAULT '',
  blob_hash TEXT NOT NULL REFERENCES readiness_blobs(hash),
  observed_at TEXT NOT NULL,
  cta_label TEXT,
  cta_url TEXT,
  share_hash TEXT UNIQUE,
  share_expires_at TEXT,
  report_views INTEGER NOT NULL DEFAULT 0,
  cta_clicks INTEGER NOT NULL DEFAULT 0,
  converted_domain_id TEXT REFERENCES domains(id) ON DELETE SET NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_prospects_user ON prospects(user_id, created_at);
CREATE INDEX idx_prospects_blob ON prospects(blob_hash);
CREATE INDEX idx_prospects_expiry ON prospects(expires_at);

-- Contact details a visitor chose to give. Report delivery and marketing are separate choices.
CREATE TABLE leads (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  prospect_id TEXT NOT NULL REFERENCES prospects(id) ON DELETE CASCADE,
  name TEXT,
  email TEXT NOT NULL,
  contact_consent INTEGER NOT NULL CHECK (contact_consent = 1),
  marketing_consent INTEGER NOT NULL DEFAULT 0,
  consent_version TEXT NOT NULL,
  consent_text TEXT NOT NULL,
  withdraw_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (prospect_id)
);
CREATE INDEX idx_leads_user ON leads(user_id, created_at);
CREATE INDEX idx_leads_expiry ON leads(expires_at);

-- First-party exports the customer chose to import. Rows stay together because they are only ever
-- read, replaced and deleted as one import.
CREATE TABLE performance_imports (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  domain_id TEXT NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
  source TEXT NOT NULL CHECK (source IN ('gsc_ai','bing_ai','ga4_ai')),
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  row_count INTEGER NOT NULL,
  rows_json TEXT NOT NULL CHECK (json_valid(rows_json)),
  created_at TEXT NOT NULL,
  UNIQUE (domain_id, source, content_hash)
);
CREATE INDEX idx_performance_domain ON performance_imports(domain_id, source, period_end);

-- A private client page over one domain group or one domain.
CREATE TABLE client_portals (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  domain_ids TEXT NOT NULL CHECK (json_valid(domain_ids)),
  message TEXT NOT NULL DEFAULT '',
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  questionnaire TEXT CHECK (questionnaire IS NULL OR json_valid(questionnaire)),
  questionnaire_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_client_portals_user ON client_portals(user_id);

-- A schedule always prepares the report and an in-app notice. Email is an extra leg that needs a
-- recipient who confirmed the address. The recipient's own token is stored encrypted, because each
-- report email carries the link that stops them.
CREATE TABLE report_schedules (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  domain_id TEXT NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
  email TEXT,
  email_state TEXT NOT NULL DEFAULT 'none' CHECK (email_state IN ('none','unverified','verified','unsubscribed','suppressed')),
  frequency TEXT NOT NULL CHECK (frequency IN ('weekly','monthly')),
  day INTEGER NOT NULL CHECK (day BETWEEN 0 AND 28),
  hour INTEGER NOT NULL CHECK (hour BETWEEN 0 AND 23),
  time_zone TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active','paused')),
  recipient_hash TEXT NOT NULL UNIQUE,
  recipient_token TEXT,
  verified_at TEXT,
  next_run_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_report_schedules_due ON report_schedules(state, next_run_at);
CREATE INDEX idx_report_schedules_user ON report_schedules(user_id);

-- A frozen report version. The key makes a repeated scheduler run a no-op.
CREATE TABLE report_deliveries (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  domain_id TEXT NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
  schedule_id TEXT REFERENCES report_schedules(id) ON DELETE SET NULL,
  period_key TEXT NOT NULL,
  snapshot TEXT NOT NULL CHECK (json_valid(snapshot)),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  views INTEGER NOT NULL DEFAULT 0,
  acknowledged_at TEXT,
  acknowledged_by TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (schedule_id, period_key)
);
CREATE INDEX idx_report_deliveries_user ON report_deliveries(user_id, created_at);
CREATE INDEX idx_report_deliveries_expiry ON report_deliveries(expires_at);

CREATE TABLE api_tokens (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  scopes TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_api_tokens_user ON api_tokens(user_id);

CREATE TABLE webhook_endpoints (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('generic','slack','discord','teams')),
  url_ciphertext TEXT NOT NULL,
  url_host TEXT NOT NULL,
  secret_version INTEGER NOT NULL DEFAULT 1,
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active','paused')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_webhook_endpoints_user ON webhook_endpoints(user_id);

-- Durable outbox for every external delivery: email and webhooks. (channel, dedupe_key) makes a
-- repeated producer a no-op; the lease and attempt columns bound a repeated consumer.
CREATE TABLE outbox (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('email','webhook')),
  target_id TEXT NOT NULL,
  dedupe_key TEXT NOT NULL,
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  state TEXT NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','sending','sent','uncertain','dead','cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT NOT NULL,
  lease_until TEXT,
  last_error TEXT,
  receipt TEXT,
  sent_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (channel, target_id, dedupe_key)
);
CREATE INDEX idx_outbox_due ON outbox(state, next_attempt_at);
CREATE INDEX idx_outbox_user ON outbox(user_id, created_at);

-- Operator pause controls. Scheduled email stays off until a sending domain is verified.
INSERT OR IGNORE INTO runtime_configuration (key, value, value_type, description, min_value, max_value, updated_at) VALUES
  ('feature_readiness_enabled', 'true', 'boolean', 'AI search readiness assessment after a scan. false = scans run without the page sample and saved results stay readable.', NULL, NULL, '2026-12-26T00:00:00.000Z'),
  ('feature_prospects_enabled', 'true', 'boolean', 'Prospect audits, peer comparisons, hosted pages and widgets. false = new work is refused and saved results stay readable.', NULL, NULL, '2026-12-26T00:00:00.000Z'),
  ('feature_webhooks_enabled', 'true', 'boolean', 'Outbound webhook delivery. false = events stay queued.', NULL, NULL, '2026-12-26T00:00:00.000Z'),
  ('feature_report_email_enabled', 'false', 'boolean', 'Report email delivery. Turn on only after the sending domain is verified and a controlled delivery has arrived.', NULL, NULL, '2026-12-26T00:00:00.000Z'),
  ('scheduled_page_sample_limit', '20', 'integer', 'Most important pages checked per site in a scheduled scan.', 0, 20, '2026-12-26T00:00:00.000Z');
