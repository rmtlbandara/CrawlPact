import type { RobotsSemantics } from "@crawlpact/robots";

/**
 * Ruleset versions (SRS §28.12, `ruleset_versions`). Findings and the
 * Policy Health Score are persisted at scan time under the ruleset that was
 * active then, and the report re-reads persisted evidence (robots.txt, RSL,
 * Content Signals) at view time. Every behaviour introduced after the
 * first published ruleset is therefore keyed to the scan's own ruleset, so
 * an older scan is never silently re-interpreted by newer logic, and
 * rolling the active ruleset back (`rollbackRulesetVersion`) genuinely
 * restores the earlier behaviour for new scans.
 */

/** First published ruleset (2026-07-28). */
export const RULESET_2026_07_2 = "rules_2026_07_2";

/** Robots.txt Content Signals, RSL 1.0 validation/discovery, and neutral
 * treatment of optional signals in the score (2026-10-15). */
export const RULESET_2026_10_1 = "rules_2026_10_1";

/** RFC 9309 matching fixes (empty Allow/Disallow match nothing; percent-
 * encoding normalisation) and per-crawler Content Signals resolution
 * (2026-12-08). Same scoring/findings logic as 2026.10.1 otherwise. */
export const RULESET_2026_12_1 = "rules_2026_12_1";

export type RulesetCapabilities = {
  /** Path-matching semantics passed to `evaluateRobots` (see
   * packages/robots/src/evaluator.ts). Older rulesets keep the historical
   * semantics so their scans replay exactly. */
  robotsSemantics: RobotsSemantics;
  /** Read `Content-Signal` lines from robots.txt, per User-agent group. */
  robotsContentSignals: boolean;
  /** Validate RSL against RSL 1.0 and use §4 discovery. */
  rsl10: boolean;
  /** Absent optional signals (RSL, Content Signals, llms.txt) neither add
   * nor remove score; only broken declarations do. Info-level robots.txt
   * notes no longer count as syntax problems. */
  neutralOptionalSignals: boolean;
};

const LEGACY: RulesetCapabilities = {
  robotsSemantics: "legacy_2026_07",
  robotsContentSignals: false,
  rsl10: false,
  neutralOptionalSignals: false,
};

const OCTOBER_2026: RulesetCapabilities = {
  robotsSemantics: "legacy_2026_07",
  robotsContentSignals: true,
  rsl10: true,
  neutralOptionalSignals: true,
};

const DECEMBER_2026: RulesetCapabilities = {
  ...OCTOBER_2026,
  robotsSemantics: "rfc9309_2026_12",
};

/**
 * Capabilities for a ruleset id. `null` (scans recorded before rulesets
 * existed) and 2026.07.2 get the original behaviour; 2026.10.1 keeps its
 * October behaviour exactly; 2026.12.1 and any later id get the current
 * behaviour.
 */
export function rulesetCapabilities(rulesetVersionId: string | null): RulesetCapabilities {
  if (rulesetVersionId === null || rulesetVersionId === RULESET_2026_07_2) return LEGACY;
  if (rulesetVersionId === RULESET_2026_10_1) return OCTOBER_2026;
  return DECEMBER_2026;
}

/** Robots matching semantics for a ruleset id (shortcut used by evaluators). */
export function robotsSemanticsFor(rulesetVersionId: string | null): RobotsSemantics {
  return rulesetCapabilities(rulesetVersionId).robotsSemantics;
}
