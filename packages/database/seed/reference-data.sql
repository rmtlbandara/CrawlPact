-- CrawlPact reference/catalog data — safe for every environment, including
-- production, unlike seed.sql (which is local-development-only: a dev admin
-- fixture and sample content).
--
-- Every INSERT here is `INSERT OR IGNORE`, keyed on each table's real
-- primary key — this file is idempotent by construction, not by extra
-- scripting logic: running it against an empty database inserts every row;
-- running it again (or against a database that already has some rows,
-- default or admin-customised) changes nothing, since a primary-key
-- conflict is silently skipped rather than overwritten. Safe to run
-- repeatedly, in any order, against local, preview, or production.
--
-- Found needed 2026-07-28: production's `plans` and `admin_roles` tables
-- were never seeded, which made every account-registration attempt fail on
-- a foreign-key violation (`users.plan_id -> plans.id`) since the database
-- was created — see docs/status/KNOWN_RISKS.md. `runtime_configuration` had
-- the same gap; lower urgency since every read of it has an in-code
-- fallback default (`lib/runtime-config.ts`), but the Super Admin runtime
-- configuration UI (SRS §28.16) has nothing to display or edit without
-- these rows — `lib/admin/runtime-config.ts`'s `updateRuntimeConfig` can
-- only update a key that already exists as a row; it never creates one.
--
-- Deliberately NOT included here (stays local-dev-only in seed.sql): the
-- "Founder (Local Dev Fixture)" super admin account only — every actor
-- reference below uses NULL instead.
--
-- The crawler registry (crawler_operators/crawlers/registry_versions/
-- ruleset_versions) IS included, added 2026-07-28: this is the same real,
-- source-verified-against-each-operator's-own-documentation registry the
-- product's public SEO content (crawler-reference pages, docs/registry/
-- SOURCE_VERIFICATION_POLICY.md) is already built around — not dev/test
-- data. Its absence in production is a hard blocker, not a cosmetic gap:
-- `lib/registry-data.ts`'s `getActiveRegistry()` requires an active
-- `registry_versions` row and an active `ruleset_versions` row before any
-- scan can run at all — found 2026-07-28 when enabling
-- `AUDIT_ENGINE_ENABLED` in production surfaced `SERVICE_UNAVAILABLE: No
-- active crawler registry release is configured` as the very next blocker.

-- 1. Plans (SRS §8) — exact values, matching migrations/0001_plans.sql -----
INSERT OR IGNORE INTO plans (
  id, name, annual_price_usd_cents, saved_domain_limit, monitoring_frequency,
  history_retention_days, manual_rescans_per_domain_per_month,
  domain_groups_enabled, csv_export_enabled, print_ready_report_tier,
  private_atom_feed_enabled, batch_import_limit, agency_branding_enabled,
  scenario_evaluations_per_month, scenario_paths_per_run, saved_scenarios_limit,
  baseline_revisions_retained
) VALUES
  ('free', 'Free', 0, 1, 'none', 30, 2, 0, 0, 'basic', 0, 0, 0, 15, 3, 1, 0),
  ('solo', 'Solo', 7900, 5, 'monthly', 365, 5, 0, 0, 'full', 1, 0, 0, 75, 10, 15, 3),
  ('pro', 'Pro', 17900, 25, 'weekly', 730, 10, 1, 1, 'full', 1, 10, 0, 300, 25, 100, 5),
  ('agency', 'Agency', 39900, 100, 'weekly', 1095, 20, 1, 1, 'full', 1, 100, 1, 1200, 50, 500, 10);

-- 1a. Plan prices (Phase 6, migration 0021) — see
-- docs/billing/APPROVED_PRICING_AND_ENTITLEMENT_MATRIX.md and
-- docs/billing/PADDLE_LIVE_CATALOG_MAP.md. Paddle price/product IDs are public identifiers, not
-- secrets — safe to commit. `production` rows use the real live catalog (verified via Paddle
-- MCP readback 2026-08-04); `sandbox` rows use obviously-fake placeholder IDs, following the
-- existing `pri_sandbox_placeholder` convention, since no sandbox account was available this
-- phase — see docs/billing/PADDLE_LIVE_PREFLIGHT_CHANGE_MANIFEST.md. Both environments' rows
-- coexist safely in every database copy: the application only ever queries the row matching its
-- own runtime `PADDLE_ENVIRONMENT`, so a production-environment row sitting inert in a local
-- dev/test database is harmless — it's a public identifier, never used because that server's own
-- environment never matches it.
INSERT OR IGNORE INTO plan_prices (
  id, plan_id, environment, interval, amount_usd_cents,
  paddle_product_id, paddle_price_id, active_for_new_checkout, legacy,
  effective_date
) VALUES
  -- Current, active-for-new-checkout production prices.
  ('solo_month_production', 'solo', 'production', 'month', 900, 'pro_01kyfjzj2pte9mcgyg4f3smpem', 'pri_01kz5ttr3ke4kz63y6yx6bh5tk', 1, 0, '2026-08-04T00:00:00.000Z'),
  ('solo_year_production', 'solo', 'production', 'year', 8900, 'pro_01kyfjzj2pte9mcgyg4f3smpem', 'pri_01kz5ttr64b2m9p930t2n660dj', 1, 0, '2026-08-04T00:00:00.000Z'),
  ('pro_month_production', 'pro', 'production', 'month', 1900, 'pro_01kyfjzj6xdb6he6mygawd165n', 'pri_01kz5ttr946mfx6qr6gq3n7k2b', 1, 0, '2026-08-04T00:00:00.000Z'),
  ('pro_year_production', 'pro', 'production', 'year', 18900, 'pro_01kyfjzj6xdb6he6mygawd165n', 'pri_01kz5ttrbf0v9t3yntw2azbgzz', 1, 0, '2026-08-04T00:00:00.000Z'),
  ('agency_month_production', 'agency', 'production', 'month', 3900, 'pro_01kyfjzjb29p9y2ebtbxzx6nkv', 'pri_01kz5ttrdwg6gbzj0054ffnshy', 1, 0, '2026-08-04T00:00:00.000Z'),
  ('agency_year_production', 'agency', 'production', 'year', 38900, 'pro_01kyfjzjb29p9y2ebtbxzx6nkv', 'pri_01kz5ttrgbgjhn91qn146n23kn', 1, 0, '2026-08-04T00:00:00.000Z'),
  -- Legacy production annual prices — pre-existing, unarchived, never offered to new checkout;
  -- kept so the real existing subscriber's webhook events keep resolving to a plan forever. See
  -- docs/billing/LEGACY_PRICE_AND_SUBSCRIBER_POLICY.md.
  ('solo_year_production_legacy', 'solo', 'production', 'year', 7900, 'pro_01kyfjzj2pte9mcgyg4f3smpem', 'pri_01kyfjzj3t4x2t4dqrmnkjj0r2', 0, 1, '2026-07-26T00:00:00.000Z'),
  ('pro_year_production_legacy', 'pro', 'production', 'year', 17900, 'pro_01kyfjzj6xdb6he6mygawd165n', 'pri_01kyfjzj81k6w2ds6r6a2jcv93', 0, 1, '2026-07-26T00:00:00.000Z'),
  ('agency_year_production_legacy', 'agency', 'production', 'year', 39900, 'pro_01kyfjzjb29p9y2ebtbxzx6nkv', 'pri_01kyfjzjc4tbhve9czw1dq2b1b', 0, 1, '2026-07-26T00:00:00.000Z'),
  -- Sandbox placeholders (obviously fake — BILLING_ENABLED's placeholder check in
  -- packages/config/src/env.ts already refuses to boot with these anywhere billing is enabled,
  -- exactly like the existing PADDLE_PRICE_ID_* placeholders).
  ('solo_month_sandbox', 'solo', 'sandbox', 'month', 900, 'pro_sandbox_placeholder', 'pri_sandbox_placeholder_solo_month', 1, 0, '2026-08-04T00:00:00.000Z'),
  ('solo_year_sandbox', 'solo', 'sandbox', 'year', 8900, 'pro_sandbox_placeholder', 'pri_sandbox_placeholder_solo_year', 1, 0, '2026-08-04T00:00:00.000Z'),
  ('pro_month_sandbox', 'pro', 'sandbox', 'month', 1900, 'pro_sandbox_placeholder', 'pri_sandbox_placeholder_pro_month', 1, 0, '2026-08-04T00:00:00.000Z'),
  ('pro_year_sandbox', 'pro', 'sandbox', 'year', 18900, 'pro_sandbox_placeholder', 'pri_sandbox_placeholder_pro_year', 1, 0, '2026-08-04T00:00:00.000Z'),
  ('agency_month_sandbox', 'agency', 'sandbox', 'month', 3900, 'pro_sandbox_placeholder', 'pri_sandbox_placeholder_agency_month', 1, 0, '2026-08-04T00:00:00.000Z'),
  ('agency_year_sandbox', 'agency', 'sandbox', 'year', 38900, 'pro_sandbox_placeholder', 'pri_sandbox_placeholder_agency_year', 1, 0, '2026-08-04T00:00:00.000Z');

-- 2. Admin roles (SRS §28.18 RBAC catalog) — exact values, matching
--    migrations/0007_admin_security.sql's role model ------------------------
INSERT OR IGNORE INTO admin_roles (id, name, description) VALUES
  ('super_admin', 'Super Admin', 'Full operational visibility and control (SRS §28).'),
  ('registry_manager', 'Registry Manager', 'Manage crawler registry and ruleset releases.'),
  ('billing_viewer', 'Billing Viewer', 'Read-only visibility into billing and revenue data.'),
  ('support_viewer', 'Support Viewer', 'Read-only customer support visibility.'),
  ('security_administrator', 'Security Administrator', 'Manage security events and blocked targets.'),
  ('content_manager', 'Content Manager', 'Manage public content and system notices.');

-- 3. Runtime configuration baseline (SRS §28.16) — exact values, matching
--    the safe defaults every reader of lib/runtime-config.ts already
--    assumes as its in-code fallback ----------------------------------------
INSERT OR IGNORE INTO runtime_configuration (key, value, value_type, description, min_value, max_value) VALUES
  ('anonymous_audit_daily_limit', '20', 'integer', 'Max anonymous audits per IP per day.', 1, 1000),
  ('manual_scan_timeout_seconds', '20', 'integer', 'Per-resource fetch timeout during a scan.', 1, 60),
  ('scan_total_timeout_seconds', '30', 'integer', 'Total wall-clock budget for one scan across all resources (FR-FET-007).', 5, 120),
  ('max_body_size_bytes', '2097152', 'integer', 'Maximum response body size accepted from a scanned resource.', 1024, 10485760),
  ('scan_redirect_limit', '5', 'integer', 'Maximum redirects followed per resource (FR-FET-005).', 0, 10),
  ('scan_external_request_limit', '12', 'integer', 'Maximum external requests per scan (FR-FET-008).', 1, 50),
  ('maintenance_mode', 'false', 'boolean', 'Global maintenance mode switch (SRS §28.17).', NULL, NULL),
  ('scheduler_paused', 'false', 'boolean', 'Pauses the scheduled monitoring sweep globally during an incident (SRS §28.10). Paddle webhooks and the public site remain unaffected.', NULL, NULL),
  ('monitoring_scan_batch_size', '20', 'integer', 'Maximum domains claimed per scheduled monitoring sweep.', 1, 200),
  ('monitoring_claim_lock_minutes', '15', 'integer', 'How long a claimed domain is locked against a second concurrent sweep.', 1, 120),
  ('monitoring_failure_pause_threshold', '5', 'integer', 'Consecutive scan failures before monitoring auto-pauses for a domain.', 1, 20),
  ('anonymous_scan_retention_days', '7', 'integer', 'Days an anonymous (unowned) scan is kept before the daily retention job purges it.', 1, 90),
  ('account_deletion_grace_period_days', '30', 'integer', 'Cancellable grace period before a pending-deletion account is hard-deleted.', 1, 180);

-- 4. Crawler registry operators — real, source-documented AI/search crawler
--    operators (matches the public crawler-reference content) -------------
INSERT OR IGNORE INTO crawler_operators (id, name, website_url) VALUES
  ('op_openai', 'OpenAI', 'https://openai.com'),
  ('op_anthropic', 'Anthropic', 'https://anthropic.com'),
  ('op_perplexity', 'Perplexity AI', 'https://perplexity.ai'),
  ('op_google', 'Google', 'https://google.com'),
  ('op_common_crawl', 'Common Crawl Foundation', 'https://commoncrawl.org'),
  ('op_apple', 'Apple', 'https://apple.com'),
  ('op_meta', 'Meta', 'https://meta.com'),
  ('op_amazon', 'Amazon', 'https://amazon.com'),
  ('op_microsoft', 'Microsoft', 'https://microsoft.com'),
  ('op_duckduckgo', 'DuckDuckGo', 'https://duckduckgo.com');

-- 5. Crawler registry — 26 real, source-verified crawlers (see each row's
--    official_source_url). `approved_by_user_id` is NULL here (not the
--    local-dev fixture user) since this file must be safe to run in
--    production, where that user never exists -----------------------------
INSERT OR IGNORE INTO crawlers (
  id, operator_id, name, user_agent_token, purpose, description,
  official_source_url, lifecycle_status, first_verified_at, last_verified_at,
  approved_by_user_id
) VALUES
  ('crw_gptbot', 'op_openai', 'GPTBot', 'GPTBot', 'training',
   'Used by OpenAI to crawl content that may be used to train future models.',
   'https://developers.openai.com/api/docs/bots', 'active', '2026-01-01', '2026-07-24', NULL),
  ('crw_oai_searchbot', 'op_openai', 'OAI-SearchBot', 'OAI-SearchBot', 'search',
   'Used to surface and link to websites in ChatGPT search results.',
   'https://developers.openai.com/api/docs/bots', 'active', '2026-01-01', '2026-07-24', NULL),
  ('crw_chatgpt_user', 'op_openai', 'ChatGPT-User', 'ChatGPT-User', 'user_triggered',
   'Fetches a page in direct response to a user request inside ChatGPT.',
   'https://developers.openai.com/api/docs/bots', 'active', '2026-01-01', '2026-07-24', NULL),
  ('crw_claudebot', 'op_anthropic', 'ClaudeBot', 'ClaudeBot', 'training',
   'Used by Anthropic to crawl content for model training.',
   'https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler',
   'active', '2026-01-01', '2026-07-24', NULL),
  ('crw_claude_user', 'op_anthropic', 'Claude-User', 'Claude-User', 'user_triggered',
   'Fetches a page in direct response to a user request inside a Claude product.',
   'https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler',
   'active', '2026-01-01', '2026-07-24', NULL),
  ('crw_perplexitybot', 'op_perplexity', 'PerplexityBot', 'PerplexityBot', 'search',
   'Indexes web content to serve Perplexity''s AI-powered search answers.',
   'https://docs.perplexity.ai/guides/bots', 'active', '2026-01-01', '2026-07-01', NULL),
  ('crw_perplexity_user', 'op_perplexity', 'Perplexity-User', 'Perplexity-User', 'user_triggered',
   'Fetches a page in direct response to a user request inside Perplexity.',
   'https://docs.perplexity.ai/guides/bots', 'active', '2026-01-01', '2026-07-01', NULL),
  ('crw_google_extended', 'op_google', 'Google-Extended', 'Google-Extended', 'training',
   'Controls use of website content for training Gemini and Vertex AI generative models, independent of Search indexing.',
   'https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers', 'active', '2026-01-01', '2026-07-30', NULL),
  ('crw_googlebot', 'op_google', 'Googlebot', 'Googlebot', 'search',
   'Google''s primary web crawler for Search indexing.',
   'https://developers.google.com/search/docs/crawling-indexing/googlebot', 'active', '2026-01-01', '2026-07-01', NULL),
  ('crw_ccbot', 'op_common_crawl', 'CCBot', 'CCBot', 'research',
   'Builds the open Common Crawl web corpus, which is reused by many third-party model trainers.',
   'https://commoncrawl.org/ccbot', 'active', '2026-01-01', '2026-07-01', NULL),
  ('crw_applebot_extended', 'op_apple', 'Applebot-Extended', 'Applebot-Extended', 'training',
   'Controls use of website content for training Apple Intelligence and other Apple generative AI models.',
   'https://support.apple.com/en-us/119829', 'active', '2026-01-01', '2026-07-01', NULL),
  -- Added Phase 1 growth-control-plane crawler-registry freshness pass
  -- (2026-09-17): Apple's own documentation now states Applebot crawled
  -- data "may be used to provide additional context and up-to-date content
  -- when AI models are used to generate output for display in Apple
  -- products and services" — a live-context/agent-adjacent AI use distinct
  -- from Applebot-Extended's separate, opt-out-able foundation-model
  -- training role. Previously ungoverned (only the -Extended variant was
  -- tracked). Classified 'mixed', matching Amazonbot's precedent for a
  -- crawler with both a classic-search and an AI-adjacent purpose.
  ('crw_applebot', 'op_apple', 'Applebot', 'Applebot', 'mixed',
   'Powers Apple search features (Spotlight, Siri, Safari) and, per Apple''s documentation, may also provide context to Apple''s generative AI models when they generate output — distinct from Applebot-Extended, which separately governs foundation-model training.',
   'https://support.apple.com/en-us/119829', 'active', '2026-09-17', '2026-09-17', NULL),
  ('crw_meta_external_agent', 'op_meta', 'Meta-ExternalAgent', 'Meta-ExternalAgent', 'training',
   'Used by Meta to crawl content for training AI models and improving AI products.',
   'https://developers.facebook.com/docs/sharing/webmasters/web-crawlers/', 'active', '2026-01-01', '2026-07-01', NULL),
  ('crw_amazonbot', 'op_amazon', 'Amazonbot', 'Amazonbot', 'mixed',
   'Used by Amazon to improve services such as Alexa answers and other Amazon products.',
   'https://developer.amazon.com/amazonbot', 'active', '2026-01-01', '2026-07-01', NULL),
  ('crw_amzn_searchbot', 'op_amazon', 'Amzn-SearchBot', 'Amzn-SearchBot', 'search',
   'Used to improve search experiences in Amazon products and services (e.g. Alexa-eligible content). Amazon''s own documentation states it does not crawl content for generative AI model training.',
   'https://developer.amazon.com/amazonbot', 'active', '2026-07-30', '2026-07-30', NULL),
  ('crw_amzn_user', 'op_amazon', 'Amzn-User', 'Amzn-User', 'user_triggered',
   'Supports user actions, such as responding to Alexa queries that require up-to-date information. Amazon''s own documentation states it does not crawl content for generative AI model training.',
   'https://developer.amazon.com/amazonbot', 'active', '2026-07-30', '2026-07-30', NULL),
  ('crw_claude_searchbot', 'op_anthropic', 'Claude-SearchBot', 'Claude-SearchBot', 'search',
   'Navigates the web to improve search result quality and relevance for Claude users.',
   'https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler',
   'active', '2026-07-22', '2026-07-22', NULL),
  ('crw_bingbot', 'op_microsoft', 'Bingbot', 'bingbot', 'search',
   'Microsoft''s primary web crawler for Bing Search indexing.',
   -- Phase 15 (2026-08-11): the old bingbot.htm URL now redirects
   -- (bing.com/bingbot.htm -> aka.ms/bingbot -> this URL). Evidence-only
   -- correction -- the source moved, the classification did not change.
   -- The destination remains JS-rendered (manual_review_required per
   -- docs/registry/SOURCE_VERIFICATION_POLICY.md), same as before.
   'https://www.bing.com/webmaster/help/which-crawlers-does-bing-use-8c184ec0', 'active', '2026-07-22', '2026-08-11', NULL),
  ('crw_meta_web_indexer', 'op_meta', 'Meta-WebIndexer', 'Meta-WebIndexer', 'search',
   'Navigates the web to improve Meta AI search result quality.',
   'https://developers.facebook.com/docs/sharing/webmasters/web-crawlers/', 'active', '2026-07-22', '2026-07-22', NULL),
  ('crw_meta_external_ads', 'op_meta', 'Meta-ExternalAds', 'Meta-ExternalAds', 'advertising_validation',
   'Crawls the web for use cases such as improving advertising and other business-related products.',
   'https://developers.facebook.com/docs/sharing/webmasters/web-crawlers/', 'active', '2026-07-22', '2026-07-22', NULL),
  ('crw_meta_external_fetcher', 'op_meta', 'Meta-ExternalFetcher', 'Meta-ExternalFetcher', 'agent',
   'Fetches individual links at a user''s request to support agentic AI capabilities in Meta products.',
   'https://developers.facebook.com/docs/sharing/webmasters/web-crawlers/', 'active', '2026-07-22', '2026-07-22', NULL),
  ('crw_oai_adsbot', 'op_openai', 'OAI-AdsBot', 'OAI-AdsBot', 'advertising_validation',
   'Used by OpenAI to validate the safety of web pages submitted as ads on ChatGPT; not used to train generative AI foundation models.',
   'https://developers.openai.com/api/docs/bots', 'active', '2026-07-24', '2026-07-24', NULL),
  ('crw_google_cloudvertexbot', 'op_google', 'Google-CloudVertexBot', 'Google-CloudVertexBot', 'agent',
   'Crawls requested by site owners for building Vertex AI Agents.',
   'https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers', 'active', '2026-07-24', '2026-07-24', NULL),
  ('crw_googleother', 'op_google', 'GoogleOther', 'GoogleOther', 'unknown',
   'A generic crawler Google documents as usable by various internal product teams for fetching publicly accessible content; Google''s own documentation does not specify which teams or purposes.',
   'https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers', 'active', '2026-07-24', '2026-07-24', NULL),
  -- Registry release candidate (docs/registry/REGISTRY_REVERIFICATION_2026-12-14.md, E1/E2).
  -- Local mirror of the master rows the publication procedure creates in production through
  -- the Super Admin UI (createCrawlerDraft + passkey-approved publish). Merge this only after
  -- that release is active. Not members of the frozen 2026.07.3 seed release below (RISK-018).
  ('crw_duckassistbot', 'op_duckduckgo', 'DuckAssistBot', 'DuckAssistBot', 'search',
   'Crawls pages in real time for DuckDuckGo''s AI-assisted answers, which cite their sources; DuckDuckGo says the data is not used to train AI models.',
   'https://duckduckgo.com/duckduckgo-help-pages/results/duckassistbot', 'active', '2026-12-14', '2026-12-14', NULL),
  ('crw_google_agent', 'op_google', 'Google-Agent', 'Google-Agent', 'agent',
   'Used by agents hosted on Google infrastructure to navigate the web, at a user''s request.',
   'https://developers.google.com/crawling/docs/crawlers-fetchers/google-user-triggered-fetchers', 'active', '2026-12-14', '2026-12-14', NULL);

-- 6. One active registry release and one active ruleset release — required
--    by `lib/registry-data.ts`'s `getActiveRegistry()` before any scan can
--    run at all (found 2026-07-28: `SERVICE_UNAVAILABLE: No active crawler
--    registry release is configured` was the very next blocker after
--    enabling AUDIT_ENGINE_ENABLED in production) --------------------------
INSERT OR IGNORE INTO registry_versions (id, version_label, changelog, published_by_user_id, published_at, is_active)
VALUES (
  'reg_2026_07_3', '2026.07.3',
  'Full registry: 21 crawlers across 9 operators, each source-verified against the operator''s own published documentation (see docs/registry/SOURCE_VERIFICATION_POLICY.md).',
  NULL, '2026-07-28T00:00:00.000Z', 1
);

-- rules_2026_07_2, rules_2026_10_1 and rules_2026_12_1 are inserted inactive (2026.12.2 below is active). All are
-- INSERT OR IGNORE, so on an existing database (Preview, Production) this
-- never changes which ruleset is active: there, migration 0045 published
-- 2026.10.1 exactly once, and an admin rollback must survive later seed
-- re-runs. On a fresh database this yields the current ruleset active.
INSERT OR IGNORE INTO ruleset_versions (id, version_label, description, published_by_user_id, published_at, is_active)
VALUES (
  'rules_2026_07_2', '2026.07.2',
  'Conflict detection, findings, and Policy Health Score logic (packages/policy).',
  NULL, '2026-07-28T00:00:00.000Z', 0
);

INSERT OR IGNORE INTO ruleset_versions (id, version_label, description, published_by_user_id, published_at, is_active)
VALUES (
  'rules_2026_10_1', '2026.10.1',
  'Reads Content-Signal lines from robots.txt per User-agent group. Validates RSL against RSL 1.0 with robots.txt License, HTTP Link and HTML discovery. Optional declarations no longer add score when present, and only broken declarations cost points.',
  NULL, '2026-10-15T00:00:00.000Z', 0
);

-- rules_2026_12_1 (migration 0046) is inactive on a fresh database since 2026.12.2.
INSERT OR IGNORE INTO ruleset_versions (id, version_label, description, published_by_user_id, published_at, is_active)
VALUES (
  'rules_2026_12_1', '2026.12.1',
  'RFC 9309 path matching: an empty Allow or Disallow value matches nothing, and paths and patterns are percent-encoding-normalised before comparison. Bounded, non-regex wildcard matching. Content Signals resolved per crawler token with an explicit ambiguous scope. Scoring and findings otherwise unchanged from 2026.10.1.',
  NULL, '2026-12-08T00:00:00.000Z', 0
);

-- rules_2026_12_2 (migration 0050) is the active ruleset on a fresh database. On an existing
-- database INSERT OR IGNORE never changes which ruleset is active (0050 did that once).
INSERT OR IGNORE INTO ruleset_versions (id, version_label, description, published_by_user_id, published_at, is_active)
VALUES (
  'rules_2026_12_2', '2026.12.2',
  'RFC 9309 robots.txt status handling: a 4xx response other than 429 means there is no robots.txt file, so the audit is scored against an empty policy and the error page is never parsed, scored or used for the proposed file. A 429 is treated like a 5xx (incomplete, unscored). A missing default /sitemap.xml no longer costs points. Only a sitemap declared in robots.txt that cannot be retrieved or is not a sitemap, or a /sitemap.xml that returns a page that is not a sitemap, does. Applebot follows a Googlebot group when no group names Applebot, as Apple documents (support.apple.com/en-us/119829). A trailing $ counts toward rule specificity, as in Google''s parser. Otherwise unchanged from 2026.12.1.',
  NULL, '2026-12-14T00:00:00.000Z', 1
);

-- RISK-018 fix (Phase 0-18 final release, 2026-08-14): membership of an
-- already-published registry release must be exact and immutable. The prior
-- `WHERE operator_id IN (...)` form re-evaluated this SELECT against the
-- live, mutable `crawlers` table on every seed run — a new crawler added
-- later under one of these 9 operators would have been silently inserted
-- into this already-"published, immutable" release the next time this file
-- ran. The fixed id list below is the exact, verified production membership
-- of `reg_2026_07_3` (23 crawlers, read directly from the live
-- `registry_version_entries` table on 2026-08-14 — see
-- docs/registry/PHASE_00_18_REGISTRY_IMMUTABILITY_FIX.md) and can never
-- silently expand: a future crawler added to `crawlers` is invisible to
-- this INSERT regardless of its operator, exactly as an already-published
-- release's membership must behave.
INSERT OR IGNORE INTO registry_version_entries (id, registry_version_id, crawler_id, snapshot)
SELECT
  'rve_2026_07_3_' || id,
  'reg_2026_07_3',
  id,
  json_object(
    'id', id, 'name', name, 'userAgentToken', user_agent_token, 'purpose', purpose,
    'lifecycleStatus', lifecycle_status, 'officialSourceUrl', official_source_url
  )
FROM crawlers
WHERE id IN (
  'crw_amazonbot', 'crw_amzn_searchbot', 'crw_amzn_user', 'crw_applebot_extended',
  'crw_ccbot', 'crw_chatgpt_user', 'crw_claude_searchbot', 'crw_claude_user',
  'crw_claudebot', 'crw_gptbot', 'crw_google_cloudvertexbot', 'crw_google_extended',
  'crw_googleother', 'crw_googlebot', 'crw_meta_external_ads', 'crw_meta_external_agent',
  'crw_meta_external_fetcher', 'crw_meta_web_indexer', 'crw_oai_adsbot', 'crw_oai_searchbot',
  'crw_perplexity_user', 'crw_perplexitybot', 'crw_bingbot'
);
