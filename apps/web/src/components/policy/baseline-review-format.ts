import type { StatusTone } from "@crawlpact/ui";
import type { BaselineReviewState } from "@crawlpact/core";

export const REVIEW_STATE_LABELS: Record<BaselineReviewState, string> = {
  missing_approval: "No approved baseline",
  unverified: "Approved, not yet verified",
  match: "Match",
  not_yet_matching: "Not yet matching",
  website_regression: "Website regression",
  user_approved_replacement: "User-approved replacement",
  registry_only_change: "Registry-only change",
  ruleset_only_change: "Ruleset-only change",
  mixed_change: "Mixed change",
  inconclusive: "Inconclusive",
};

export const REVIEW_STATE_TONES: Record<BaselineReviewState, StatusTone> = {
  missing_approval: "unknown",
  unverified: "unknown",
  match: "success",
  not_yet_matching: "warning",
  website_regression: "error",
  user_approved_replacement: "info",
  registry_only_change: "info",
  ruleset_only_change: "info",
  mixed_change: "error",
  inconclusive: "warning",
};

/** The order filter chips and printed summaries use. */
export const REVIEW_STATE_ORDER: BaselineReviewState[] = [
  "website_regression",
  "mixed_change",
  "inconclusive",
  "not_yet_matching",
  "missing_approval",
  "unverified",
  "registry_only_change",
  "ruleset_only_change",
  "user_approved_replacement",
  "match",
];

export const PRESET_LABELS: Record<string, string> = {
  maximum_ai_visibility: "Maximum AI Visibility",
  allow_search_block_training: "Allow Search, Block Training",
  publisher_protection: "Publisher Protection",
  block_known_ai_crawlers: "Block Known AI Crawlers",
};

export function formatUtc(iso: string | null): string {
  if (!iso) return "—";
  return `${iso.slice(0, 16).replace("T", " ")} UTC`;
}
