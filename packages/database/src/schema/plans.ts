import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// Mirrors packages/database/migrations/0001_plans.sql — keep in sync
// (see ADR-0002 and the db:validate script).
export const plans = sqliteTable("plans", {
  id: text("id")
    .primaryKey()
    .$type<"free" | "solo" | "pro" | "agency" | `as231510_${1 | 2 | 3 | 4}`>(),
  name: text("name").notNull(),
  annualPriceUsdCents: integer("annual_price_usd_cents").notNull(),
  savedDomainLimit: integer("saved_domain_limit").notNull(),
  monitoringFrequency: text("monitoring_frequency")
    .notNull()
    .$type<"none" | "monthly" | "weekly">(),
  historyRetentionDays: integer("history_retention_days").notNull(),
  manualRescansPerDomainPerMonth: integer("manual_rescans_per_domain_per_month").notNull(),
  domainGroupsEnabled: integer("domain_groups_enabled", { mode: "boolean" })
    .notNull()
    .default(false),
  csvExportEnabled: integer("csv_export_enabled", { mode: "boolean" }).notNull().default(false),
  printReadyReportTier: text("print_ready_report_tier").notNull().$type<"basic" | "full">(),
  privateAtomFeedEnabled: integer("private_atom_feed_enabled", { mode: "boolean" })
    .notNull()
    .default(false),
  batchImportLimit: integer("batch_import_limit").notNull().default(0),
  agencyBrandingEnabled: integer("agency_branding_enabled", { mode: "boolean" })
    .notNull()
    .default(false),
  // Migration 0046 (December 2026 policy-workflows amendment).
  scenarioEvaluationsPerMonth: integer("scenario_evaluations_per_month").notNull().default(0),
  scenarioPathsPerRun: integer("scenario_paths_per_run").notNull().default(1),
  savedScenariosLimit: integer("saved_scenarios_limit").notNull().default(0),
  baselineRevisionsRetained: integer("baseline_revisions_retained").notNull().default(0),
  // Migration 0057 (growth release, ADR-0014). The ordered levels are documented there.
  importantUrlsPerDomain: integer("important_urls_per_domain").notNull().default(1),
  peerComparisonsPerMonth: integer("peer_comparisons_per_month").notNull().default(1),
  prospectAuditsPerMonth: integer("prospect_audits_per_month").notNull().default(0),
  reportDestinationsLimit: integer("report_destinations_limit").notNull().default(0),
  hostedPagesLimit: integer("hosted_pages_limit").notNull().default(0),
  widgetsLimit: integer("widgets_limit").notNull().default(0),
  logAnalysisLevel: integer("log_analysis_level").notNull().default(1),
  clientPortalLevel: integer("client_portal_level").notNull().default(0),
  guardLevel: integer("guard_level").notNull().default(1),
  performanceImportsEnabled: integer("performance_imports_enabled", { mode: "boolean" })
    .notNull()
    .default(false),
  executivePdfEnabled: integer("executive_pdf_enabled", { mode: "boolean" })
    .notNull()
    .default(false),
  portfolioDashboardEnabled: integer("portfolio_dashboard_enabled", { mode: "boolean" })
    .notNull()
    .default(false),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

// Mirrors packages/database/migrations/0021_plan_prices.sql — the Phase 6
// DB-backed replacement for the old flat annual-price-per-plan model. See
// docs/billing/APPROVED_PRICING_AND_ENTITLEMENT_MATRIX.md.
export const planPrices = sqliteTable("plan_prices", {
  id: text("id").primaryKey(),
  planId: text("plan_id")
    .notNull()
    .$type<"free" | "solo" | "pro" | "agency">()
    .references(() => plans.id),
  environment: text("environment").notNull().$type<"sandbox" | "production">(),
  interval: text("interval").notNull().$type<"month" | "year">(),
  amountUsdCents: integer("amount_usd_cents").notNull(),
  paddleProductId: text("paddle_product_id").notNull(),
  paddlePriceId: text("paddle_price_id").notNull(),
  activeForNewCheckout: integer("active_for_new_checkout", { mode: "boolean" })
    .notNull()
    .default(true),
  legacy: integer("legacy", { mode: "boolean" }).notNull().default(false),
  effectiveDate: text("effective_date").notNull(),
  archivedAt: text("archived_at"),
  lastVerifiedAt: text("last_verified_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});
