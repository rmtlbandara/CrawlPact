import { z } from "zod";

/**
 * Request contracts for the December 2026 policy-workflows amendment
 * (Scenario Lab, Smart Policy Fix Packs, Policy Baseline & Verify). Byte
 * limits are enforced again inside the engine (`SCENARIO_LIMITS`); these
 * are the outer, cheap bounds that reject oversized bodies early.
 */

export const POLICY_PRESET_IDS = [
  "maximum_ai_visibility",
  "allow_search_block_training",
  "publisher_protection",
  "block_known_ai_crawlers",
] as const;

const presetSchema = z.enum(POLICY_PRESET_IDS);
// 512,000 bytes ≤ 512,000 UTF-16 code units; the engine re-checks the UTF-8 byte length.
const policyText = z.string().max(512_000);
const pathList = z.array(z.string().max(2048)).max(50);

export const scenarioEvaluateRequestSchema = z.object({
  preset: presetSchema,
  /** "pasted": currentText is user supplied; "none": no current policy; "illustration": the labelled example. */
  currentSource: z.enum(["pasted", "none", "illustration"]),
  currentText: policyText.nullable(),
  candidateText: policyText,
  candidateHeader: z.string().max(8192).nullable().optional(),
  paths: pathList.default([]),
});
export type ScenarioEvaluateRequest = z.infer<typeof scenarioEvaluateRequestSchema>;

/** Authenticated evaluation: optionally starts from a saved domain's retained robots.txt observation. */
export const appScenarioEvaluateRequestSchema = scenarioEvaluateRequestSchema.extend({
  currentSource: z.enum(["pasted", "none", "illustration", "scan_snapshot"]),
  domainId: z.string().min(1).max(64).nullable().optional(),
  scanId: z.string().min(1).max(64).nullable().optional(),
  save: z
    .object({ name: z.string().trim().min(1).max(120) })
    .nullable()
    .optional(),
});
export type AppScenarioEvaluateRequest = z.infer<typeof appScenarioEvaluateRequestSchema>;

export const scenarioShareCreateSchema = z.object({
  days: z.number().int().min(1).max(30),
});

export const fixPackGenerateRequestSchema = z.object({
  preset: presetSchema.optional(),
  /** Validate a user-edited candidate instead of planning one. */
  userCandidateText: policyText.nullable().optional(),
  paths: pathList.default([]),
});
export type FixPackGenerateRequest = z.infer<typeof fixPackGenerateRequestSchema>;

export const baselineApproveRequestSchema = z.object({
  /** Exactly BASELINE_APPROVAL_STATEMENT — the approval is an explicit acknowledgement. */
  statement: z.string().max(400),
  referenceKind: z.enum(["fix_pack", "observed_scan", "scenario"]),
  referenceId: z.string().min(1).max(64),
  preset: presetSchema.optional(),
  paths: pathList.default([]),
  /** Optimistic concurrency: the baseline the user saw as active (null = none). */
  expectedActiveBaselineId: z.string().max(64).nullable(),
  reason: z.string().trim().max(500).nullable().optional(),
});
export type BaselineApproveRequest = z.infer<typeof baselineApproveRequestSchema>;

/** Review states of one saved domain in the grouped baseline review (SRS §41.6). */
export const BASELINE_REVIEW_STATES = [
  "missing_approval",
  "unverified",
  "match",
  "not_yet_matching",
  "website_regression",
  "user_approved_replacement",
  "registry_only_change",
  "ruleset_only_change",
  "mixed_change",
  "inconclusive",
] as const;
export type BaselineReviewState = (typeof BASELINE_REVIEW_STATES)[number];

/** GET /api/workspace/baseline-review — Pro and Agency only. */
export const baselineReviewQuerySchema = z.object({
  /** A group id the caller owns, or "ungrouped". Omitted = every owned domain. */
  groupId: z.string().trim().min(1).max(64).optional(),
  state: z.enum(BASELINE_REVIEW_STATES).optional(),
  /** Only domains whose latest comparable observation is older than the freshness window. */
  stale: z.enum(["true", "false"]).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type BaselineReviewQuery = z.infer<typeof baselineReviewQuerySchema>;

/** POST /api/groups/:groupId/client-shares — Agency only. */
export const groupClientShareCreateSchema = z.object({
  /** Client-facing title; the group's internal name and description are never shown. */
  title: z.string().trim().min(1).max(120),
  /** The domains in this group the client may see — at least one, never another group's. */
  domainIds: z.array(z.string().min(1).max(64)).min(1).max(100),
  days: z.number().int().min(1).max(90),
  /** Apply the owner's saved Agency brand profile (name/logo) plus optional client fields. */
  branded: z.boolean().default(false),
  clientName: z.string().trim().min(1).max(120).optional(),
  introText: z.string().trim().min(1).max(1000).optional(),
});
export type GroupClientShareCreate = z.infer<typeof groupClientShareCreateSchema>;

/** GET /api/account/policy-export — owner self-service export (RISK-059). */
export const policyExportQuerySchema = z.object({
  format: z.enum(["json", "csv"]).default("json"),
});
export type PolicyExportQuery = z.infer<typeof policyExportQuerySchema>;
