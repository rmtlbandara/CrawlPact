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

/** GET /api/account/policy-export — owner self-service export (RISK-059). */
export const policyExportQuerySchema = z.object({
  format: z.enum(["json", "csv"]).default("json"),
});
export type PolicyExportQuery = z.infer<typeof policyExportQuerySchema>;
