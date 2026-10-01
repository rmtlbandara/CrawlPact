import type { StatusTone } from "@crawlpact/ui";

/**
 * Crawler-result and finding-severity vocabulary shared by the real report (`AuditReportView`)
 * and every static preview of it (homepage sample section), so a preview can never use different
 * words or colours from the product it previews (SRS §10.23).
 */
export const RESULT_TONE: Record<string, StatusTone> = {
  allowed: "success",
  blocked: "error",
  no_explicit_rule: "warning",
  mixed: "warning",
  unknown: "unknown",
  resource_unavailable: "unknown",
  not_evaluated: "unknown",
};

export const RESULT_LABEL: Record<string, string> = {
  allowed: "Allowed",
  blocked: "Blocked",
  no_explicit_rule: "No explicit rule",
  mixed: "Mixed",
  unknown: "Unknown",
  resource_unavailable: "Resource unavailable",
  not_evaluated: "Not evaluated",
};

export const SEVERITY_TONE: Record<string, StatusTone> = {
  critical: "critical",
  high: "error",
  medium: "warning",
  low: "info",
  information: "unknown",
};

/** Change-attribution origins (lib/change-attribution.ts `ChangeOrigin`), as shown to customers. */
export const CHANGE_ORIGIN_LABEL: Record<string, string> = {
  website_policy: "Website-policy change",
  registry_driven: "Registry-driven change",
  mixed: "Mixed change",
  operational: "Operational change",
  uncertain: "Uncertain cause",
  baseline: "Baseline established",
};

/** Portfolio attention reasons (lib/portfolio.ts `AttentionReason`) — shared by the customer
 * Overview and the Agency workspace so both describe the same queue in the same words. */
export const ATTENTION_REASON_LABEL: Record<string, string> = {
  high_attention_finding: "High-attention finding",
  registry_driven_review: "Registry-driven change to review",
  website_policy_review: "Website-policy change to review",
  mixed_conflict: "Mixed policy conflict",
  monitoring_paused_after_failures: "Monitoring paused after failures",
  latest_scan_incomplete: "Latest scan incomplete",
  latest_scan_failed: "Latest scan failed",
  baseline_pending: "Baseline pending",
};
