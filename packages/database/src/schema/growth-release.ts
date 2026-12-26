import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { users } from "./identity";
import { domains, scans } from "./domains-scans";

// Mirrors packages/database/migrations/0057_growth_release.sql (ADR-0014).

export const readinessBlobs = sqliteTable("readiness_blobs", {
  hash: text("hash").primaryKey(),
  json: text("json").notNull(),
  byteLength: integer("byte_length").notNull(),
  createdAt: text("created_at").notNull(),
});

export const readinessAssessments = sqliteTable("readiness_assessments", {
  scanId: text("scan_id")
    .primaryKey()
    .references(() => scans.id, { onDelete: "cascade" }),
  blobHash: text("blob_hash")
    .notNull()
    .references(() => readinessBlobs.hash),
  modelVersion: text("model_version").notNull(),
  score: integer("score"),
  coveragePercent: integer("coverage_percent").notNull(),
  observedAt: text("observed_at").notNull(),
});

export const domainProfiles = sqliteTable("domain_profiles", {
  domainId: text("domain_id")
    .primaryKey()
    .references(() => domains.id, { onDelete: "cascade" }),
  searchIntent: text("search_intent")
    .notNull()
    .default("undeclared")
    .$type<"allow" | "restrict" | "undeclared">(),
  trainingIntent: text("training_intent")
    .notNull()
    .default("undeclared")
    .$type<"allow" | "restrict" | "undeclared">(),
  importantUrls: text("important_urls").notNull().default("[]"),
  platform: text("platform"),
  updatedAt: text("updated_at").notNull(),
});

export const readinessIssues = sqliteTable(
  "readiness_issues",
  {
    domainId: text("domain_id")
      .notNull()
      .references(() => domains.id, { onDelete: "cascade" }),
    checkId: text("check_id").notNull(),
    episode: integer("episode").notNull(),
    state: text("state").notNull().$type<"open" | "inconclusive" | "resolved">(),
    firstSeenAt: text("first_seen_at").notNull(),
    lastSeenAt: text("last_seen_at").notNull(),
    resolvedAt: text("resolved_at"),
  },
  (t) => [primaryKey({ columns: [t.domainId, t.checkId, t.episode] })],
);

export type FeatureUsageKind = "peer_comparison" | "prospect_audit";

export const featureUsage = sqliteTable("feature_usage", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").notNull().$type<FeatureUsageKind>(),
  period: text("period").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  payloadHash: text("payload_hash").notNull(),
  status: text("status").notNull().$type<"reserved" | "finalized" | "released">(),
  resultId: text("result_id"),
  createdAt: text("created_at").notNull(),
  finalizedAt: text("finalized_at"),
});

export const peerComparisons = sqliteTable("peer_comparisons", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  domainId: text("domain_id")
    .notNull()
    .references(() => domains.id, { onDelete: "cascade" }),
  peerOrigin: text("peer_origin").notNull(),
  targetHash: text("target_hash")
    .notNull()
    .references(() => readinessBlobs.hash),
  peerHash: text("peer_hash")
    .notNull()
    .references(() => readinessBlobs.hash),
  createdAt: text("created_at").notNull(),
});

export const prospectPages = sqliteTable("prospect_pages", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").notNull().$type<"hosted" | "widget">(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  intro: text("intro").notNull().default(""),
  providerName: text("provider_name").notNull(),
  accent: text("accent").notNull().default("#1f4fd8"),
  ctaLabel: text("cta_label"),
  ctaUrl: text("cta_url"),
  privacyUrl: text("privacy_url"),
  allowedOrigins: text("allowed_origins").notNull().default("[]"),
  collectContact: integer("collect_contact", { mode: "boolean" }).notNull().default(false),
  state: text("state").notNull().default("active").$type<"active" | "paused">(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export type ProspectStatus = "new" | "contacted" | "qualified" | "won" | "lost";

export const prospects = sqliteTable("prospects", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  pageId: text("page_id").references(() => prospectPages.id, { onDelete: "set null" }),
  origin: text("origin").notNull(),
  label: text("label").notNull(),
  status: text("status").notNull().default("new").$type<ProspectStatus>(),
  notes: text("notes").notNull().default(""),
  blobHash: text("blob_hash")
    .notNull()
    .references(() => readinessBlobs.hash),
  observedAt: text("observed_at").notNull(),
  ctaLabel: text("cta_label"),
  ctaUrl: text("cta_url"),
  shareHash: text("share_hash").unique(),
  shareExpiresAt: text("share_expires_at"),
  reportViews: integer("report_views").notNull().default(0),
  ctaClicks: integer("cta_clicks").notNull().default(0),
  convertedDomainId: text("converted_domain_id").references(() => domains.id, {
    onDelete: "set null",
  }),
  expiresAt: text("expires_at").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const leads = sqliteTable("leads", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  prospectId: text("prospect_id")
    .notNull()
    .references(() => prospects.id, { onDelete: "cascade" }),
  name: text("name"),
  email: text("email").notNull(),
  contactConsent: integer("contact_consent", { mode: "boolean" }).notNull(),
  marketingConsent: integer("marketing_consent", { mode: "boolean" }).notNull().default(false),
  consentVersion: text("consent_version").notNull(),
  consentText: text("consent_text").notNull(),
  withdrawHash: text("withdraw_hash").notNull().unique(),
  expiresAt: text("expires_at").notNull(),
  createdAt: text("created_at").notNull(),
});

export const performanceImports = sqliteTable("performance_imports", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  domainId: text("domain_id")
    .notNull()
    .references(() => domains.id, { onDelete: "cascade" }),
  source: text("source").notNull().$type<"gsc_ai" | "bing_ai" | "ga4_ai">(),
  periodStart: text("period_start").notNull(),
  periodEnd: text("period_end").notNull(),
  contentHash: text("content_hash").notNull(),
  rowCount: integer("row_count").notNull(),
  rowsJson: text("rows_json").notNull(),
  createdAt: text("created_at").notNull(),
});

export const clientPortals = sqliteTable("client_portals", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  domainIds: text("domain_ids").notNull(),
  message: text("message").notNull().default(""),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: text("expires_at").notNull(),
  revokedAt: text("revoked_at"),
  questionnaire: text("questionnaire"),
  questionnaireAt: text("questionnaire_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export type ReportEmailState = "none" | "unverified" | "verified" | "unsubscribed" | "suppressed";

export const reportSchedules = sqliteTable("report_schedules", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  domainId: text("domain_id")
    .notNull()
    .references(() => domains.id, { onDelete: "cascade" }),
  email: text("email"),
  emailState: text("email_state").notNull().default("none").$type<ReportEmailState>(),
  frequency: text("frequency").notNull().$type<"weekly" | "monthly">(),
  day: integer("day").notNull(),
  hour: integer("hour").notNull(),
  timeZone: text("time_zone").notNull(),
  state: text("state").notNull().default("active").$type<"active" | "paused">(),
  recipientHash: text("recipient_hash").notNull().unique(),
  recipientToken: text("recipient_token"),
  verifiedAt: text("verified_at"),
  nextRunAt: text("next_run_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const reportDeliveries = sqliteTable("report_deliveries", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  domainId: text("domain_id")
    .notNull()
    .references(() => domains.id, { onDelete: "cascade" }),
  scheduleId: text("schedule_id").references(() => reportSchedules.id, { onDelete: "set null" }),
  periodKey: text("period_key").notNull(),
  snapshot: text("snapshot").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: text("expires_at").notNull(),
  revokedAt: text("revoked_at"),
  views: integer("views").notNull().default(0),
  acknowledgedAt: text("acknowledged_at"),
  acknowledgedBy: text("acknowledged_by"),
  createdAt: text("created_at").notNull(),
});

export const apiTokens = sqliteTable("api_tokens", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  scopes: text("scopes").notNull(),
  expiresAt: text("expires_at").notNull(),
  lastUsedAt: text("last_used_at"),
  revokedAt: text("revoked_at"),
  createdAt: text("created_at").notNull(),
});

export type WebhookFormat = "generic" | "slack" | "discord" | "teams";

export const webhookEndpoints = sqliteTable("webhook_endpoints", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  format: text("format").notNull().$type<WebhookFormat>(),
  urlCiphertext: text("url_ciphertext").notNull(),
  urlHost: text("url_host").notNull(),
  secretVersion: integer("secret_version").notNull().default(1),
  state: text("state").notNull().default("active").$type<"active" | "paused">(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export type OutboxState = "queued" | "sending" | "sent" | "uncertain" | "dead" | "cancelled";

export const outbox = sqliteTable("outbox", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  channel: text("channel").notNull().$type<"email" | "webhook">(),
  targetId: text("target_id").notNull(),
  dedupeKey: text("dedupe_key").notNull(),
  payload: text("payload").notNull(),
  state: text("state").notNull().default("queued").$type<OutboxState>(),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: text("next_attempt_at").notNull(),
  leaseUntil: text("lease_until"),
  lastError: text("last_error"),
  receipt: text("receipt"),
  sentAt: text("sent_at"),
  createdAt: text("created_at").notNull(),
});
