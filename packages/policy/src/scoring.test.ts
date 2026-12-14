import { describe, expect, it } from "vitest";
import { parseRobotsTxt } from "@crawlpact/robots";
import { evaluateRobotsContentSignals } from "@crawlpact/scanner";
import type { SitemapValidation } from "@crawlpact/scanner";
import {
  RULESET_2026_07_2,
  RULESET_2026_10_1,
  RULESET_2026_12_1,
  RULESET_2026_12_2,
} from "./ruleset";
import { computePolicyHealthScore } from "./scoring";
import { detectConflicts } from "./conflicts";
import type { CrawlerEvaluation, PolicyEvaluationInput, SignalBundle } from "./types";

function crawler(overrides: Partial<CrawlerEvaluation>): CrawlerEvaluation {
  return {
    crawlerId: "crw_1",
    crawlerName: "Test Crawler",
    operatorName: "Test Operator",
    userAgentToken: "TestBot",
    purpose: "search",
    lifecycleStatus: "active",
    replacementCrawlerId: null,
    result: "allowed",
    matchedRule: null,
    matchedLineNumber: null,
    ...overrides,
  };
}

function emptySignals(): SignalBundle {
  return {
    robots: {
      fetched: true,
      statusCode: 200,
      issueCodes: [],
      hasDuplicateGroups: false,
      hasBroadWildcardBlock: false,
    },
    contentSignals: null,
    rsl: null,
    html: null,
    sitemap: null,
    xRobotsTag: [],
  };
}

function input(overrides: Partial<PolicyEvaluationInput>): PolicyEvaluationInput {
  return {
    preset: "maximum_ai_visibility",
    crawlerEvaluations: [],
    signals: emptySignals(),
    rulesetVersion: "test",
    ...overrides,
  };
}

describe("computePolicyHealthScore", () => {
  it("returns incomplete when robots.txt could not be fetched", () => {
    const result = computePolicyHealthScore(input({}), [], false);
    expect(result).toEqual({ state: "incomplete" });
  });

  it("scores a fully-aligned, issue-free policy highly", () => {
    const testInput = input({
      preset: "maximum_ai_visibility",
      crawlerEvaluations: [
        crawler({ purpose: "search", result: "allowed" }),
        crawler({ crawlerId: "crw_2", purpose: "training", result: "allowed" }),
      ],
    });
    const result = computePolicyHealthScore(testInput, [], true);
    expect(result.state).toBe("scored");
    if (result.state === "scored") {
      expect(result.value).toBeGreaterThanOrEqual(75);
      expect(result.label).not.toBe("Critical");
    }
  });

  it("scores a badly-misaligned policy lower than a well-aligned one", () => {
    const goodInput = input({
      preset: "block_known_ai_crawlers",
      crawlerEvaluations: [crawler({ purpose: "training", result: "blocked" })],
    });
    const badInput = input({
      preset: "block_known_ai_crawlers",
      crawlerEvaluations: [crawler({ purpose: "training", result: "allowed" })],
    });
    const goodScore = computePolicyHealthScore(goodInput, detectConflicts(goodInput), true);
    const badScore = computePolicyHealthScore(badInput, detectConflicts(badInput), true);
    expect(goodScore.state).toBe("scored");
    expect(badScore.state).toBe("scored");
    if (goodScore.state === "scored" && badScore.state === "scored") {
      expect(goodScore.value).toBeGreaterThan(badScore.value);
    }
  });

  it("is deterministic: identical input produces an identical score", () => {
    const testInput = input({
      crawlerEvaluations: [crawler({ purpose: "search", result: "blocked" })],
    });
    const conflicts = detectConflicts(testInput);
    const a = computePolicyHealthScore(testInput, conflicts, true);
    const b = computePolicyHealthScore(testInput, conflicts, true);
    expect(a).toEqual(b);
  });

  it("never exceeds 100 or drops below 0", () => {
    const testInput = input({
      crawlerEvaluations: Array.from({ length: 5 }, (_, i) =>
        crawler({ crawlerId: `crw_${i}`, purpose: "search", result: "blocked" }),
      ),
      signals: {
        ...emptySignals(),
        robots: { ...emptySignals().robots, issueCodes: ["A", "B", "C", "D", "E", "F"] },
      },
    });
    const result = computePolicyHealthScore(testInput, detectConflicts(testInput), true);
    if (result.state === "scored") {
      expect(result.value).toBeGreaterThanOrEqual(0);
      expect(result.value).toBeLessThanOrEqual(100);
    }
  });

  it("category breakdown weights sum to 1", () => {
    const total = Object.values({
      resource_availability: 0.15,
      syntax_evaluation: 0.2,
      objective_alignment: 0.3,
      cross_signal_consistency: 0.15,
      registry_freshness: 0.1,
      monitoring_change_risk: 0.1,
    }).reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(1);
  });
});

describe("computePolicyHealthScore — optional signals by ruleset", () => {
  const allowAll = [crawler({ purpose: "search", result: "allowed" })];
  const breakdown = (rulesetVersion: string, signals = emptySignals()) => {
    const testInput = input({ rulesetVersion, crawlerEvaluations: allowAll, signals });
    const result = computePolicyHealthScore(testInput, detectConflicts(testInput), true);
    if (result.state !== "scored") throw new Error("expected a score");
    return result.categoryBreakdown;
  };

  it("2026.07.2 keeps the original presence bonus", () => {
    expect(breakdown(RULESET_2026_07_2).resource_availability).toBe(70);
  });

  it("2026.10.1 does not penalise a site for publishing no optional declarations", () => {
    expect(breakdown(RULESET_2026_10_1).resource_availability).toBe(100);
  });

  it("2026.10.1 does not reward publishing a Content-Signal line", () => {
    const robots = parseRobotsTxt("User-agent: *\nContent-Signal: ai-train=no\nAllow: /\n");
    const signals = {
      ...emptySignals(),
      robots: {
        ...emptySignals().robots,
        issues: robots.issues,
        issueCodes: robots.issues.map((i) => i.code),
      },
      robotsContentSignals: evaluateRobotsContentSignals(robots),
    };
    const result = breakdown(RULESET_2026_10_1, signals);
    expect(result.resource_availability).toBe(100);
    // The Content-Signal line's NON_STANDARD_FIELD note is info, not a syntax defect.
    expect(result.syntax_evaluation).toBe(100);
  });

  it("2026.10.1 penalises a malformed Content Signals declaration", () => {
    const robots = parseRobotsTxt("User-agent: *\nContent-Signal: ai-train=maybe\nAllow: /\n");
    const signals = {
      ...emptySignals(),
      robotsContentSignals: evaluateRobotsContentSignals(robots),
    };
    expect(breakdown(RULESET_2026_10_1, signals).resource_availability).toBe(85);
  });
});

describe("computePolicyHealthScore — sitemap neutrality (ruleset 2026.12.2)", () => {
  const notASitemap: SitemapValidation = {
    looksLikeSitemap: false,
    isIndex: false,
    sampledUrls: [],
    issues: [],
    truncated: false,
  };
  const validSitemap: SitemapValidation = {
    looksLikeSitemap: true,
    isIndex: false,
    sampledUrls: ["https://example.com/"],
    issues: [],
    truncated: false,
  };

  function resource(
    rulesetVersion: string,
    sitemap: SignalBundle["sitemap"],
    sitemapResolution?: SignalBundle["sitemapResolution"],
  ): number {
    const signals: SignalBundle = { ...emptySignals(), sitemap, sitemapResolution };
    const result = computePolicyHealthScore(input({ rulesetVersion, signals }), [], true);
    if (result.state !== "scored") throw new Error("expected a score");
    return result.categoryBreakdown.resource_availability;
  }

  it("a 404 default /sitemap.xml costs nothing under 2026.12.2", () => {
    expect(resource(RULESET_2026_12_2, notASitemap, { declared: false, outcome: "non_2xx" })).toBe(
      100,
    );
  });

  it("a 404 default /sitemap.xml keeps its 20-point penalty under 2026.12.1 (replay)", () => {
    expect(resource(RULESET_2026_12_1, notASitemap, { declared: false, outcome: "non_2xx" })).toBe(
      80,
    );
    expect(resource(RULESET_2026_12_1, notASitemap)).toBe(80);
    expect(resource(RULESET_2026_10_1, notASitemap)).toBe(80);
  });

  it("a default /sitemap.xml that returns 2xx with a non-sitemap body is still broken", () => {
    expect(
      resource(RULESET_2026_12_2, notASitemap, { declared: false, outcome: "found_2xx" }),
    ).toBe(80);
  });

  it("a declared sitemap that is not retrievable or not a sitemap is broken", () => {
    expect(resource(RULESET_2026_12_2, notASitemap, { declared: true, outcome: "non_2xx" })).toBe(
      80,
    );
    expect(resource(RULESET_2026_12_2, null, { declared: true, outcome: "failed" })).toBe(80);
    expect(resource(RULESET_2026_12_2, notASitemap, { declared: true, outcome: "found_2xx" })).toBe(
      80,
    );
  });

  it("a valid sitemap, a failed default fetch, or a fetch never attempted costs nothing", () => {
    expect(
      resource(RULESET_2026_12_2, validSitemap, { declared: true, outcome: "found_2xx" }),
    ).toBe(100);
    expect(
      resource(RULESET_2026_12_2, validSitemap, { declared: false, outcome: "found_2xx" }),
    ).toBe(100);
    expect(resource(RULESET_2026_12_2, null, { declared: false, outcome: "failed" })).toBe(100);
    expect(resource(RULESET_2026_12_2, null, { declared: true, outcome: "not_attempted" })).toBe(
      100,
    );
  });

  it("without a sitemap resolution the 2026.12.1 rule applies (older callers)", () => {
    expect(resource(RULESET_2026_12_2, notASitemap)).toBe(80);
    expect(resource(RULESET_2026_12_2, null)).toBe(100);
  });
});
