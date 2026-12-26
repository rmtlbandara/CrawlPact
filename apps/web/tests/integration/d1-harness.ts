import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Miniflare } from "miniflare";
import type { D1Database, R2Bucket } from "@cloudflare/workers-types";

/**
 * Real D1-backed test harness (Miniflare, no production credentials — see
 * docs/testing/TEST_STRATEGY.md, which explicitly deferred this to "the
 * first endpoint that actually reads/writes a table"). Applies the actual
 * forward-only migration files as-is, so a test run exercises the same
 * schema the real deployment does rather than a hand-maintained fixture
 * that could silently drift from it.
 */

const MIGRATIONS_DIR = fileURLToPath(
  new URL("../../../../packages/database/migrations", import.meta.url),
);

function splitStatements(sql: string): string[] {
  // Strips both full-line and trailing inline `-- ...` comments. Safe here
  // because none of these migrations ever put a literal `--` inside a
  // string value (verified with `grep -n "'.*--.*'"` across migrations/).
  const withoutComments = sql
    .split("\n")
    .map((line) => {
      const commentIndex = line.indexOf("--");
      return commentIndex === -1 ? line : line.slice(0, commentIndex);
    })
    .join("\n");
  return withoutComments
    .split(";")
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
}

export type D1TestHarness = {
  db: D1Database;
  /** A real (simulated by Miniflare) R2 bucket, for the history archive. */
  history: R2Bucket;
  dispose: () => Promise<void>;
};

export async function createD1TestHarness(): Promise<D1TestHarness> {
  const mf = new Miniflare({
    modules: true,
    script: "export default { async fetch() { return new Response('ok'); } };",
    d1Databases: { DB: ":memory:" },
    r2Buckets: { HISTORY: "history" },
  });

  const db = await mf.getD1Database("DB");
  const history = (await mf.getR2Bucket("HISTORY")) as unknown as R2Bucket;

  const migrationFiles = readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith(".sql"))
    .sort();

  for (const file of migrationFiles) {
    const sql = readFileSync(`${MIGRATIONS_DIR}/${file}`, "utf-8");
    const statements = splitStatements(sql).map((statement) => db.prepare(statement));
    try {
      // Each forward-only migration is one D1 transaction, as it is in the
      // deploy workflow. A single IPC round trip also bounds local socket use.
      if (statements.length) await db.batch(statements);
    } catch (error) {
      throw new Error(`Migration ${file} failed: ${(error as Error).message}`, { cause: error });
    }
  }

  // Mirrors packages/database/seed/seed.sql's plan rows exactly (SRS §8) so
  // tests can exercise every plan tier's entitlements, not just "free".
  await db
    .prepare(
      `INSERT INTO plans (
        id, name, annual_price_usd_cents, saved_domain_limit, monitoring_frequency,
        history_retention_days, manual_rescans_per_domain_per_month,
        domain_groups_enabled, csv_export_enabled, print_ready_report_tier,
        private_atom_feed_enabled, batch_import_limit, agency_branding_enabled,
        scenario_evaluations_per_month, scenario_paths_per_run, saved_scenarios_limit,
        baseline_revisions_retained,
        important_urls_per_domain, peer_comparisons_per_month, prospect_audits_per_month,
        report_destinations_limit, hosted_pages_limit, widgets_limit, log_analysis_level,
        client_portal_level, guard_level, performance_imports_enabled, executive_pdf_enabled,
        portfolio_dashboard_enabled
      ) VALUES
        ('free', 'Free', 0, 1, 'none', 30, 2, 0, 0, 'basic', 0, 0, 0, 15, 3, 1, 0, 1, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0),
        ('solo', 'Solo', 7900, 5, 'monthly', 365, 5, 0, 0, 'full', 1, 0, 0, 75, 10, 15, 3, 5, 10, 20, 3, 1, 0, 2, 1, 1, 1, 1, 1),
        ('pro', 'Pro', 17900, 25, 'weekly', 730, 10, 1, 1, 'full', 1, 10, 0, 300, 25, 100, 5, 10, 30, 50, 10, 3, 1, 3, 2, 2, 1, 1, 1),
        ('agency', 'Agency', 39900, 100, 'weekly', 1095, 20, 1, 1, 'full', 1, 100, 1, 1200, 50, 500, 10, 20, 75, 150, 20, 10, 5, 4, 3, 3, 1, 1, 1)`,
    )
    .run();

  // Mirrors packages/database/seed/reference-data.sql's Phase 6 `plan_prices` rows exactly
  // (sandbox environment only — real production Paddle IDs are irrelevant to tests, which always
  // run with PADDLE_ENVIRONMENT="sandbox"), plus one legacy row so tests can exercise the
  // "existing subscriber on a retired price" path. IDs are deliberately predictable
  // (`pri_test_<plan>_<interval>`) so tests can reference them directly without a lookup.
  await db
    .prepare(
      `INSERT INTO plan_prices (
        id, plan_id, environment, interval, amount_usd_cents,
        paddle_product_id, paddle_price_id, active_for_new_checkout, legacy, effective_date
      ) VALUES
        ('solo_month_sandbox', 'solo', 'sandbox', 'month', 900, 'pro_test_solo', 'pri_test_solo_month', 1, 0, '2026-08-04T00:00:00.000Z'),
        ('solo_year_sandbox', 'solo', 'sandbox', 'year', 8900, 'pro_test_solo', 'pri_test_solo_year', 1, 0, '2026-08-04T00:00:00.000Z'),
        ('pro_month_sandbox', 'pro', 'sandbox', 'month', 1900, 'pro_test_pro', 'pri_test_pro_month', 1, 0, '2026-08-04T00:00:00.000Z'),
        ('pro_year_sandbox', 'pro', 'sandbox', 'year', 18900, 'pro_test_pro', 'pri_test_pro_year', 1, 0, '2026-08-04T00:00:00.000Z'),
        ('agency_month_sandbox', 'agency', 'sandbox', 'month', 3900, 'pro_test_agency', 'pri_test_agency_month', 1, 0, '2026-08-04T00:00:00.000Z'),
        ('agency_year_sandbox', 'agency', 'sandbox', 'year', 38900, 'pro_test_agency', 'pri_test_agency_year', 1, 0, '2026-08-04T00:00:00.000Z'),
        ('solo_year_sandbox_legacy', 'solo', 'sandbox', 'year', 7900, 'pro_test_solo', 'pri_test_solo_year_legacy', 0, 1, '2026-07-26T00:00:00.000Z')`,
    )
    .run();

  // A minimal active registry release (one operator, one crawler) so tests
  // that call getActiveRegistry()/runAudit() (e.g. the monitoring sweep)
  // don't need to hand-roll this every time.
  const now = new Date().toISOString();
  await db
    .prepare(
      "INSERT INTO crawler_operators (id, name, created_at, updated_at) VALUES ('op_test', 'Test Operator', ?, ?)",
    )
    .bind(now, now)
    .run();
  await db
    .prepare(
      `INSERT INTO crawlers (
        id, operator_id, name, user_agent_token, purpose, description,
        official_source_url, lifecycle_status, first_verified_at, last_verified_at,
        created_at, updated_at
      ) VALUES ('crawler_test', 'op_test', 'TestBot', 'TestBot', 'search', 'Test crawler', 'https://example.test/testbot', 'active', ?, ?, ?, ?)`,
    )
    .bind(now, now, now, now)
    .run();
  await db
    .prepare(
      "INSERT INTO registry_versions (id, version_label, changelog, is_active, published_at, checksum, created_at) VALUES ('reg_test', 'test-1', 'Initial test registry.', 1, ?, 'test-fixture-checksum', ?)",
    )
    .bind(now, now)
    .run();
  // Phase 15: getActiveRegistry() resolves crawlers from
  // registry_version_entries' frozen snapshot, not a live join — this
  // fixture's active release needs a matching entry for `crawler_test` or
  // every test relying on getActiveRegistry()/runAudit() would silently
  // see an empty registry.
  await db
    .prepare(
      `INSERT INTO registry_version_entries (id, registry_version_id, crawler_id, snapshot, snapshot_schema_version)
       VALUES ('rve_test', 'reg_test', 'crawler_test', ?, 2)`,
    )
    .bind(
      JSON.stringify({
        schemaVersion: 2,
        id: "crawler_test",
        operatorId: "op_test",
        operatorName: "Test Operator",
        name: "TestBot",
        userAgentToken: "TestBot",
        alternativeTokens: [],
        purpose: "search",
        description: "Test crawler",
        officialSourceUrl: "https://example.test/testbot",
        lifecycleStatus: "active",
        replacementCrawlerId: null,
        publishedIpInfo: null,
        firstVerifiedAt: now,
        lastVerifiedAt: now,
      }),
    )
    .run();
  await db
    .prepare(
      "INSERT INTO ruleset_versions (id, version_label, description, is_active, created_at) VALUES ('rules_test', 'test-1', 'Initial test ruleset.', 1, ?)",
    )
    .bind(now)
    .run();

  // Mirrors seed.sql's admin_roles rows exactly — an FK target for
  // admin_role_assignments, needed by any admin-shell integration test that
  // promotes a signed-up test user to an admin role.
  await db
    .prepare(
      `INSERT INTO admin_roles (id, name, description) VALUES
        ('super_admin', 'Super Admin', 'Full operational visibility and control (SRS §28).'),
        ('registry_manager', 'Registry Manager', 'Manage crawler registry and ruleset releases.'),
        ('billing_viewer', 'Billing Viewer', 'Read-only visibility into billing and revenue data.'),
        ('support_viewer', 'Support Viewer', 'Read-only customer support visibility.'),
        ('security_administrator', 'Security Administrator', 'Manage security events and blocked targets.'),
        ('content_manager', 'Content Manager', 'Manage public content and system notices.')`,
    )
    .run();

  // Mirrors seed.sql's runtime_configuration defaults (SRS §28) — tests can
  // still override individual keys afterwards via a plain UPDATE.
  await db
    .prepare(
      "INSERT INTO runtime_configuration (key, value, value_type, description, min_value, max_value) VALUES ('anonymous_audit_daily_limit', '20', 'integer', 'Max anonymous audits per IP per day.', 1, 1000)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO runtime_configuration (key, value, value_type, description, min_value, max_value) VALUES ('scan_total_timeout_seconds', '30', 'integer', 'Total wall-clock budget for one scan across all resources (FR-FET-007).', 5, 120)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO runtime_configuration (key, value, value_type, description, min_value, max_value) VALUES ('maintenance_mode', 'false', 'boolean', 'Global maintenance mode switch (SRS §28.17).', NULL, NULL)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO runtime_configuration (key, value, value_type, description, min_value, max_value) VALUES ('scheduler_paused', 'false', 'boolean', 'Pauses the scheduled monitoring sweep globally (SRS §28.10).', NULL, NULL)",
    )
    .run();
  await db
    .prepare(
      `INSERT INTO runtime_configuration (key, value, value_type, description, min_value, max_value) VALUES
        ('monitoring_scan_batch_size', '20', 'integer', 'Maximum domains claimed per scheduled monitoring sweep.', 1, 200),
        ('monitoring_claim_lock_minutes', '15', 'integer', 'How long a claimed domain is locked against a second concurrent sweep.', 1, 120),
        ('monitoring_failure_pause_threshold', '5', 'integer', 'Consecutive scan failures before monitoring auto-pauses for a domain.', 1, 20),
        ('anonymous_scan_retention_days', '7', 'integer', 'Days an anonymous scan is kept before purge.', 1, 90),
        ('account_deletion_grace_period_days', '30', 'integer', 'Cancellable grace period before hard-deletion.', 1, 180)`,
    )
    .run();

  return {
    db: db as unknown as D1Database,
    history,
    dispose: () => mf.dispose(),
  };
}
