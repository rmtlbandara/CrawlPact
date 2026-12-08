import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { users } from "./identity";
import { domainGroups, domains, scans } from "./domains-scans";
import { registryVersions, rulesetVersions } from "./registry";

// Mirrors packages/database/migrations/0046_policy_workflows.sql (December 2026
// policy-workflows amendment: Scenario Lab, Fix Packs, Policy Baseline & Verify).

export type PolicyPresetId =
  | "maximum_ai_visibility"
  | "allow_search_block_training"
  | "publisher_protection"
  | "block_known_ai_crawlers";

export const policyScenarios = sqliteTable("policy_scenarios", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  domainId: text("domain_id").references(() => domains.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  preset: text("preset").notNull().$type<PolicyPresetId>(),
  sourceKind: text("source_kind").notNull().$type<"pasted" | "scan_snapshot" | "illustration">(),
  sourceScanId: text("source_scan_id").references(() => scans.id, { onDelete: "set null" }),
  currentText: text("current_text"),
  currentHash: text("current_hash"),
  candidateText: text("candidate_text").notNull(),
  candidateHash: text("candidate_hash").notNull(),
  candidateHeader: text("candidate_header"),
  pathsJson: text("paths_json").notNull(),
  registryVersionId: text("registry_version_id")
    .notNull()
    .references(() => registryVersions.id),
  rulesetVersionId: text("ruleset_version_id")
    .notNull()
    .references(() => rulesetVersions.id),
  inputHash: text("input_hash").notNull(),
  summaryJson: text("summary_json").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const scenarioUsage = sqliteTable("scenario_usage", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  period: text("period").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  payloadHash: text("payload_hash").notNull(),
  kind: text("kind").notNull().$type<"evaluation" | "fix_pack">(),
  status: text("status").notNull().$type<"reserved" | "finalized" | "released">(),
  createdAt: text("created_at").notNull(),
  finalizedAt: text("finalized_at"),
});

export const scenarioShares = sqliteTable("scenario_shares", {
  id: text("id").primaryKey(),
  scenarioId: text("scenario_id")
    .notNull()
    .references(() => policyScenarios.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: text("expires_at").notNull(),
  revokedAt: text("revoked_at"),
  createdAt: text("created_at").notNull(),
});

export type FixPackStateId =
  "draft" | "validated_in_simulation" | "needs_manual_review" | "rejected_unsafe";

export const policyFixPacks = sqliteTable("policy_fix_packs", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  domainId: text("domain_id").references(() => domains.id, { onDelete: "cascade" }),
  scenarioId: text("scenario_id").references(() => policyScenarios.id, { onDelete: "set null" }),
  sourceScanId: text("source_scan_id").references(() => scans.id, { onDelete: "set null" }),
  version: integer("version").notNull(),
  state: text("state").notNull().$type<FixPackStateId>(),
  preset: text("preset").notNull().$type<PolicyPresetId>(),
  sourceHash: text("source_hash"),
  registryVersionId: text("registry_version_id")
    .notNull()
    .references(() => registryVersions.id),
  rulesetVersionId: text("ruleset_version_id")
    .notNull()
    .references(() => rulesetVersions.id),
  packJson: text("pack_json").notNull(),
  createdAt: text("created_at").notNull(),
});

export const policyBaselines = sqliteTable("policy_baselines", {
  id: text("id").primaryKey(),
  domainId: text("domain_id")
    .notNull()
    .references(() => domains.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  status: text("status").notNull().$type<"active" | "superseded" | "retired">(),
  preset: text("preset").notNull().$type<PolicyPresetId>(),
  pathsJson: text("paths_json").notNull(),
  expectationsJson: text("expectations_json").notNull(),
  referenceKind: text("reference_kind")
    .notNull()
    .$type<"fix_pack" | "observed_scan" | "scenario">(),
  referenceId: text("reference_id"),
  referenceScanId: text("reference_scan_id").references(() => scans.id, { onDelete: "set null" }),
  referenceRobotsHash: text("reference_robots_hash"),
  registryVersionId: text("registry_version_id")
    .notNull()
    .references(() => registryVersions.id),
  rulesetVersionId: text("ruleset_version_id")
    .notNull()
    .references(() => rulesetVersions.id),
  approvedByUserId: text("approved_by_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  approvedAt: text("approved_at").notNull(),
  approvalReason: text("approval_reason"),
  payloadPruned: integer("payload_pruned", { mode: "boolean" }).notNull().default(false),
  supersededAt: text("superseded_at"),
  createdAt: text("created_at").notNull(),
});

export type BaselineOutcomeId =
  | "match"
  | "not_yet_matching"
  | "website_regression"
  | "user_approved_replacement"
  | "registry_only_change"
  | "ruleset_only_change"
  | "mixed_change"
  | "inconclusive";

export const baselineVerifications = sqliteTable("baseline_verifications", {
  id: text("id").primaryKey(),
  baselineId: text("baseline_id")
    .notNull()
    .references(() => policyBaselines.id, { onDelete: "cascade" }),
  domainId: text("domain_id")
    .notNull()
    .references(() => domains.id, { onDelete: "cascade" }),
  scanId: text("scan_id").references(() => scans.id, { onDelete: "set null" }),
  trigger: text("trigger").notNull().$type<"manual" | "scheduled" | "baseline_replaced">(),
  outcome: text("outcome").notNull().$type<BaselineOutcomeId>(),
  observedRobotsHash: text("observed_robots_hash"),
  registryVersionId: text("registry_version_id"),
  rulesetVersionId: text("ruleset_version_id"),
  detailsJson: text("details_json").notNull(),
  notifiedAt: text("notified_at"),
  createdAt: text("created_at").notNull(),
});

// Mirrors packages/database/migrations/0048_group_review_shares.sql (closure release):
// Agency client-scoped, expiring, revocable group baseline review links.
export const groupReviewShares = sqliteTable("group_review_shares", {
  id: text("id").primaryKey(),
  ownerUserId: text("owner_user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  groupId: text("group_id")
    .notNull()
    .references(() => domainGroups.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  title: text("title").notNull(),
  domainIdsJson: text("domain_ids_json").notNull(),
  agencyBranding: text("agency_branding"),
  expiresAt: text("expires_at").notNull(),
  revokedAt: text("revoked_at"),
  createdAt: text("created_at").notNull(),
});
