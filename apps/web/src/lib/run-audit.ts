import { runScan } from "@crawlpact/scanner";
import type { RunScanOptions } from "@crawlpact/scanner";
import { evaluateRobots } from "@crawlpact/robots";
import type { ParsedRobots } from "@crawlpact/robots";
import {
  buildFindings,
  buildRobotsDiff,
  computePolicyHealthScore,
  detectConflicts,
  fullProposedText,
  generateRecommendations,
  rulesetCapabilities,
} from "@crawlpact/policy";
import type {
  CrawlerEvaluation,
  PolicyEvaluationInput,
  SignalBundle,
  SitemapResolution,
  PolicyPreset,
} from "@crawlpact/policy";
import type { CrawlerPurpose, LifecycleStatus } from "@crawlpact/registry";

export type RegistryCrawlerRow = {
  id: string;
  name: string;
  operatorName: string;
  userAgentToken: string;
  purpose: CrawlerPurpose;
  lifecycleStatus: LifecycleStatus;
  replacementCrawlerId: string | null;
};

/** A robots.txt that does not exist: no groups, no rules, no parser issues. */
const NO_ROBOTS_FILE: ParsedRobots = Object.freeze({
  originalText: "",
  lines: [],
  groups: [],
  sitemaps: [],
  issues: [],
}) as ParsedRobots;

/**
 * How a robots.txt response is interpreted under RFC 9309 §2.3.1 (ruleset
 * 2026.12.2+, `robotsHttpStatusSemantics`; SRS FR-ROB-009/010):
 * - `found`: 2xx — the body is the policy;
 * - `absent`: a 4xx other than 429 — "no robots.txt file": crawlers may
 *   access any path, nothing is parsed (the body is an error page);
 * - `unreachable`: no completed response, 429 (rate limited), 5xx, or a
 *   final 1xx/3xx — the policy is not observable, so the audit is incomplete.
 */
export type RobotsTxtAvailability = "found" | "absent" | "unreachable";

export function robotsTxtAvailability(
  fetch: { ok: true; statusCode: number } | { ok: false } | null,
): RobotsTxtAvailability {
  if (!fetch?.ok) return "unreachable";
  const status = fetch.statusCode;
  if (status >= 200 && status < 300) return "found";
  if (status >= 400 && status < 500 && status !== 429) return "absent";
  return "unreachable";
}

export type AuditResult = {
  status: "completed" | "completed_with_warnings" | "incomplete" | "target_unavailable";
  canonicalOrigin: string;
  crawlerEvaluations: CrawlerEvaluation[];
  conflicts: ReturnType<typeof detectConflicts>;
  findings: ReturnType<typeof buildFindings>;
  score: ReturnType<typeof computePolicyHealthScore>;
  recommendation: { proposedAdditions: string[]; warnings: string[] };
  diff: ReturnType<typeof buildRobotsDiff>;
  originalRobotsText: string | null;
  proposedRobotsText: string;
  externalRequestCount: number;
  scanSignals: Awaited<ReturnType<typeof runScan>>;
};

/**
 * The single place that ties the scanner (fetch+parse), the registry
 * (crawler metadata), and the policy engine (preset/conflict/findings/
 * score/recommendations) together into one audit result. Deliberately
 * framework-agnostic (no D1 access here) so it stays unit-testable without
 * mocking Astro or Cloudflare — the caller (the API route) is responsible
 * for persistence.
 */
export async function runAudit(
  canonicalOrigin: string,
  preset: PolicyPreset,
  registryCrawlers: RegistryCrawlerRow[],
  rulesetVersion: string,
  scanOptions: RunScanOptions = {},
): Promise<AuditResult> {
  // The ruleset decides the matching semantics and the robots.txt status handling, so a scan
  // recorded under an older ruleset can be replayed exactly (packages/policy/src/ruleset.ts).
  const capabilities = rulesetCapabilities(rulesetVersion);
  const semantics = capabilities.robotsSemantics;
  const statusAware = capabilities.robotsHttpStatusSemantics;

  const scanSignals = await runScan(
    canonicalOrigin,
    statusAware ? { ...scanOptions, parseRobotsOnly2xx: true } : scanOptions,
  );
  const robotsFetch = scanSignals.robotsTxt.fetch;

  let robotsFetchSucceeded: boolean;
  let parsedRobots: ParsedRobots | null;
  let robotsBody: string | null;
  if (statusAware) {
    // Ruleset 2026.12.2+: RFC 9309 §2.3.1. A 4xx (not 429) is "no robots.txt file": the audit is
    // scored against an empty policy with no parser issues, and the error body is never used —
    // not for syntax, crawler results, the diff, the proposed file, Content Signals, or sitemap/RSL
    // discovery (the scanner did not parse it). A 429, 5xx or unfinished redirect is unreachable.
    const availability = robotsTxtAvailability(robotsFetch);
    robotsFetchSucceeded = availability !== "unreachable";
    parsedRobots =
      availability === "found"
        ? scanSignals.robotsTxt.parsed
        : availability === "absent"
          ? NO_ROBOTS_FILE
          : null;
    robotsBody = availability === "found" && robotsFetch?.ok ? robotsFetch.body : null;
  } else {
    // Rulesets up to 2026.12.1 (kept for replay). `ok` means the request completed. A 5xx
    // robots.txt is unreachable, not a policy: the audit is incomplete and unscored rather than
    // scored on an error page (found 2026-10-15, when a Cloudflare 522 was recorded as a
    // "completed" scored audit). Any other completed body, including a 4xx, is parsed.
    robotsFetchSucceeded = robotsFetch?.ok === true && robotsFetch.statusCode < 500;
    parsedRobots = scanSignals.robotsTxt.parsed;
    robotsBody = robotsFetchSucceeded && robotsFetch?.ok ? robotsFetch.body : null;
  }

  const crawlerEvaluations: CrawlerEvaluation[] = registryCrawlers.map((crawler) => {
    if (!parsedRobots) {
      return {
        crawlerId: crawler.id,
        crawlerName: crawler.name,
        operatorName: crawler.operatorName,
        userAgentToken: crawler.userAgentToken,
        purpose: crawler.purpose,
        lifecycleStatus: crawler.lifecycleStatus,
        replacementCrawlerId: crawler.replacementCrawlerId,
        result: "resource_unavailable",
        matchedRule: null,
        matchedLineNumber: null,
      };
    }
    const trace = evaluateRobots(parsedRobots, crawler.userAgentToken, "/", { semantics });
    return {
      crawlerId: crawler.id,
      crawlerName: crawler.name,
      operatorName: crawler.operatorName,
      userAgentToken: crawler.userAgentToken,
      purpose: crawler.purpose,
      lifecycleStatus: crawler.lifecycleStatus,
      replacementCrawlerId: crawler.replacementCrawlerId,
      result: trace.result,
      matchedRule: trace.matchedRule
        ? `${trace.matchedRule.type} ${trace.matchedRule.pattern}`
        : null,
      matchedLineNumber: trace.lineNumber,
    };
  });

  const signals: SignalBundle = {
    robots: {
      fetched: robotsFetchSucceeded,
      statusCode: scanSignals.robotsTxt.fetch?.ok ? scanSignals.robotsTxt.fetch.statusCode : null,
      issueCodes: parsedRobots?.issues.map((i) => i.code) ?? [],
      hasDuplicateGroups: parsedRobots?.issues.some((i) => i.code === "DUPLICATE_GROUP") ?? false,
      hasBroadWildcardBlock:
        parsedRobots?.issues.some((i) => i.code === "BROAD_WILDCARD_BLOCK") ?? false,
      issues: parsedRobots?.issues.map((i) => ({ code: i.code, severity: i.severity })) ?? [],
    },
    contentSignals: scanSignals.contentSignals,
    robotsContentSignals: scanSignals.robotsContentSignals,
    rsl: scanSignals.rsl.parsed,
    rsl10: {
      discovery: scanSignals.rslDiscovery,
      validation: scanSignals.rslValidation,
      // A licence counts as retrieved only when a 2xx body (or an inline script) was validated —
      // `fetch.ok` alone also covers a completed 404 (orchestrator.ts).
      retrieved: scanSignals.rslValidation !== null,
    },
    html: scanSignals.homepage.parsed,
    sitemap: scanSignals.sitemap.parsed,
    ...(capabilities.sitemapAbsenceNeutral
      ? { sitemapResolution: sitemapResolutionFor(scanSignals, parsedRobots) }
      : {}),
    xRobotsTag: scanSignals.xRobotsTag,
  };

  const evaluationInput: PolicyEvaluationInput = {
    preset,
    crawlerEvaluations,
    signals,
    rulesetVersion,
  };

  const conflicts = detectConflicts(evaluationInput);
  const findings = buildFindings(conflicts, rulesetVersion);
  const score = computePolicyHealthScore(evaluationInput, conflicts, robotsFetchSucceeded);
  const recommendation = generateRecommendations(conflicts, crawlerEvaluations);
  const originalRobotsText = robotsBody;
  const diff = buildRobotsDiff(originalRobotsText ?? "", recommendation.proposedAdditions);
  const proposedRobotsText = fullProposedText(
    originalRobotsText ?? "",
    recommendation.proposedAdditions,
  );

  let status: AuditResult["status"];
  if (!scanSignals.robotsTxt.fetch) {
    // The safe-fetch chokepoint refused to even attempt the request (e.g.
    // the target failed validation) — see ADR-0005.
    status = "target_unavailable";
  } else if (!robotsFetchSucceeded) {
    // The request was attempted but did not complete (DNS/timeout/etc.) —
    // the audit still produced a result, just an incomplete one.
    status = "incomplete";
  } else if (findings.some((f) => f.severity === "critical" || f.severity === "high")) {
    status = "completed_with_warnings";
  } else {
    status = "completed";
  }

  return {
    status,
    canonicalOrigin,
    crawlerEvaluations,
    conflicts,
    findings,
    score,
    recommendation,
    diff,
    originalRobotsText,
    proposedRobotsText,
    externalRequestCount: scanSignals.externalRequestCount,
    scanSignals,
  };
}

/**
 * Where the scan's sitemap came from and how its fetch ended (ruleset
 * 2026.12.2+ scoring). A sitemap is "declared" when a valid `Sitemap:` line in
 * the effective robots.txt named it — the scanner fetched that URL instead of
 * the default `/sitemap.xml` (packages/scanner/src/orchestrator.ts). With a
 * 4xx robots.txt the effective file is empty, so nothing is declared.
 */
function sitemapResolutionFor(
  scanSignals: Awaited<ReturnType<typeof runScan>>,
  effectiveRobots: ParsedRobots | null,
): SitemapResolution {
  const declared = effectiveRobots?.sitemaps.some((entry) => entry.valid) ?? false;
  const fetch = scanSignals.sitemap.fetch;
  let outcome: SitemapResolution["outcome"];
  if (!fetch) outcome = "not_attempted";
  else if (!fetch.ok) outcome = "failed";
  else if (fetch.statusCode >= 200 && fetch.statusCode < 300) outcome = "found_2xx";
  else outcome = "non_2xx";
  return { declared, outcome };
}
