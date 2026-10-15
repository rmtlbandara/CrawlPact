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

export type RulesetCapabilities = {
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
  robotsContentSignals: false,
  rsl10: false,
  neutralOptionalSignals: false,
};

const CURRENT: RulesetCapabilities = {
  robotsContentSignals: true,
  rsl10: true,
  neutralOptionalSignals: true,
};

/**
 * Capabilities for a ruleset id. `null` (scans recorded before rulesets
 * existed) and 2026.07.2 get the original behaviour; any later ruleset gets
 * the current behaviour.
 */
export function rulesetCapabilities(rulesetVersionId: string | null): RulesetCapabilities {
  if (rulesetVersionId === null || rulesetVersionId === RULESET_2026_07_2) return LEGACY;
  return CURRENT;
}
