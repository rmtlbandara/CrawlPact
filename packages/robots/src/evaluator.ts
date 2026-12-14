import { normalizePathForMatching, patternMatches } from "./matcher";
import type { ParsedRobots, RobotsGroup, RobotsMatchTrace, RobotsRule } from "./types";
import { userAgentFallbackFor } from "./user-agent-fallbacks";
import type { UserAgentFallback } from "./user-agent-fallbacks";

/**
 * Which matching semantics to apply. Scans keep the semantics of the
 * ruleset they were recorded under (packages/policy/src/ruleset.ts), so a
 * historical result can be replayed exactly:
 *
 * - `legacy_2026_07` — the behaviour shipped with rulesets 2026.07.2 and
 *   2026.10.1: an empty `Disallow:`/`Allow:` value is treated as a rule that
 *   matches every path, and paths/patterns are compared byte-for-byte with
 *   no percent-encoding normalisation.
 * - `rfc9309_2026_12` — ruleset 2026.12.1: an empty `Allow:`/`Disallow:`
 *   value matches nothing (the near-universal "allow everything" file
 *   `User-agent: *` + `Disallow:` is *allowed*, as RFC 9309 §2.2.2 and
 *   Google's documented interpretation both require), and paths and
 *   patterns are percent-encoding-normalised before comparison
 *   (RFC 9309 §2.2.2).
 * - `rfc9309_2026_12b` — ruleset 2026.12.2: everything in `rfc9309_2026_12`,
 *   plus (a) operator-documented User-agent fallbacks
 *   (user-agent-fallbacks.ts — e.g. Applebot follows a Googlebot group when no
 *   group names Applebot), tried only when no group names the crawler's own
 *   token and before `*`; and (b) a trailing `$` counts toward rule
 *   specificity (pattern length + 1 when end-anchored), for parity with
 *   Google's reference parser, so `Disallow: /$` beats `Allow: /` at `/`.
 *
 * All use the same bounded matcher (matcher.ts); the matcher change is a
 * pure performance/safety fix with identical results.
 */
export type RobotsSemantics = "legacy_2026_07" | "rfc9309_2026_12" | "rfc9309_2026_12b";

export type EvaluateRobotsOptions = { semantics?: RobotsSemantics };

/** A rule prepared for one semantics: normalised pattern + whether it can ever match. */
type PreparedRule = { rule: RobotsRule; pattern: string; active: boolean };

function prepareRule(rule: RobotsRule, semantics: RobotsSemantics): PreparedRule {
  if (semantics === "legacy_2026_07") {
    return { rule, pattern: rule.pattern, active: true };
  }
  const active = !(rule.pattern.length === 0 && !rule.anchored);
  return { rule, pattern: normalizePathForMatching(rule.pattern), active };
}

function normalisePath(path: string, semantics: RobotsSemantics): string {
  if (semantics === "legacy_2026_07") return path;
  const withSlash = path.length === 0 ? "/" : path;
  return normalizePathForMatching(withSlash);
}

/** How the applicable groups were chosen for a crawler token. */
export type ApplicableGroupSelection = {
  groups: RobotsGroup[];
  /**
   * `token`: groups naming the crawler's own token; `fallback`: groups naming
   * an operator-documented fallback token (`rfc9309_2026_12b` only);
   * `wildcard`: the `*` groups; `none`: nothing applies.
   */
  via: "token" | "fallback" | "wildcard" | "none";
  /** Set only when `via === "fallback"`. */
  fallback: { rule: UserAgentFallback; matchedToken: string } | null;
};

function groupsNaming(groups: RobotsGroup[], lowerToken: string): RobotsGroup[] {
  return groups.filter((group) =>
    group.userAgents.some((agent) => agent.toLowerCase() === lowerToken),
  );
}

/**
 * Group selection (RFC 9309 §2.2.1): every group naming the token
 * (case-insensitively), combined. Under `rfc9309_2026_12b`, when none does,
 * the groups naming an operator-documented fallback token are used next.
 * Otherwise the `*` groups.
 */
export function selectApplicableGroups(
  groups: RobotsGroup[],
  crawlerToken: string,
  semantics: RobotsSemantics = "legacy_2026_07",
): ApplicableGroupSelection {
  const exact = groupsNaming(groups, crawlerToken.toLowerCase());
  if (exact.length > 0) return { groups: exact, via: "token", fallback: null };
  if (semantics === "rfc9309_2026_12b") {
    const rule = userAgentFallbackFor(crawlerToken);
    for (const fallbackToken of rule?.fallbackTokens ?? []) {
      const viaFallback = groupsNaming(groups, fallbackToken);
      if (rule && viaFallback.length > 0) {
        return {
          groups: viaFallback,
          via: "fallback",
          fallback: { rule, matchedToken: fallbackToken },
        };
      }
    }
  }
  const wildcard = groups.filter((group) => group.userAgents.some((agent) => agent.trim() === "*"));
  return {
    groups: wildcard,
    via: wildcard.length > 0 ? "wildcard" : "none",
    fallback: null,
  };
}

/** Exact-token groups, or the wildcard groups when none name the token (RFC 9309 §2.2.1). */
export function findApplicableGroups(
  groups: RobotsGroup[],
  crawlerToken: string,
  semantics: RobotsSemantics = "legacy_2026_07",
): RobotsGroup[] {
  return selectApplicableGroups(groups, crawlerToken, semantics).groups;
}

/** Rule specificity: `$` counts as one octet under `rfc9309_2026_12b` only. */
function specificity(candidate: PreparedRule, semantics: RobotsSemantics): number {
  const anchorBonus = semantics === "rfc9309_2026_12b" && candidate.rule.anchored ? 1 : 0;
  return candidate.pattern.length + anchorBonus;
}

/** Sentence prefixed to every explanation that used a documented fallback. */
function fallbackSentence(selection: ApplicableGroupSelection): string {
  if (!selection.fallback) return "";
  const { rule, matchedToken } = selection.fallback;
  const target = rule.fallbackDisplay[matchedToken] ?? matchedToken;
  return `${rule.crawlerDisplay} follows the ${target} group (${rule.documentedBy}-documented fallback: no group names ${rule.crawlerDisplay}; source: ${rule.sourceUrl}). `;
}

/**
 * Evaluates whether `crawlerToken` may access `path`, per the combined rules
 * of every applicable group (RFC 9309 §2.2.1 — groups matching the same
 * token are combined, not just the first one used). Returns a full trace
 * (SRS FR-ROB-007): applicable group, matched rule, line number, and a
 * plain-language explanation, so every report can cite its exact evidence.
 *
 * Most specific (longest pattern; under `rfc9309_2026_12b` a trailing `$`
 * counts as one more octet) match wins; an equal-length Allow/Disallow
 * tie resolves to Allow (RFC 9309 §2.2.2 "SHOULD use the least restrictive").
 */
export function evaluateRobots(
  parsed: ParsedRobots,
  crawlerToken: string,
  path: string,
  options: EvaluateRobotsOptions = {},
): RobotsMatchTrace {
  const semantics = options.semantics ?? "legacy_2026_07";
  const selection = selectApplicableGroups(parsed.groups, crawlerToken, semantics);
  const applicable = selection.groups;
  const prefix = fallbackSentence(selection);

  if (applicable.length === 0) {
    return {
      crawlerToken,
      path,
      applicableGroupUserAgents: null,
      matchedRule: null,
      lineNumber: null,
      result: "no_explicit_rule",
      explanation: `No group in robots.txt names "${crawlerToken}" and no wildcard (*) group exists.`,
    };
  }

  const normalisedPath = normalisePath(path, semantics);
  const prepared = applicable
    .flatMap((group) => group.rules)
    .map((rule) => prepareRule(rule, semantics))
    .filter((candidate) => candidate.active);
  const matching = prepared.filter((candidate) =>
    patternMatches(candidate.pattern, candidate.rule.anchored, normalisedPath),
  );

  if (matching.length === 0) {
    return {
      crawlerToken,
      path,
      applicableGroupUserAgents: applicable.flatMap((g) => g.userAgents),
      matchedRule: null,
      lineNumber: null,
      result: "allowed",
      explanation: `${prefix}An applicable group was found but no rule matches "${path}"; robots.txt defaults to allow when no rule matches.`,
    };
  }

  let best = matching[0]!;
  for (const candidate of matching.slice(1)) {
    const bestSpec = specificity(best, semantics);
    const spec = specificity(candidate, semantics);
    if (
      spec > bestSpec ||
      (spec === bestSpec && candidate.rule.type === "allow" && best.rule.type === "disallow")
    ) {
      best = candidate;
    }
  }

  const rule = best.rule;
  return {
    crawlerToken,
    path,
    applicableGroupUserAgents: applicable.flatMap((g) => g.userAgents),
    matchedRule: rule,
    lineNumber: rule.lineNumber,
    result: rule.type === "allow" ? "allowed" : "blocked",
    explanation:
      prefix +
      (rule.type === "allow"
        ? `Line ${rule.lineNumber} allows "${rule.pattern}${rule.anchored ? "$" : ""}", the most specific matching rule.`
        : `Line ${rule.lineNumber} disallows "${rule.pattern}${rule.anchored ? "$" : ""}", the most specific matching rule.`),
  };
}
