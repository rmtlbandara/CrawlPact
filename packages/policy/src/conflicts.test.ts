import { describe, expect, it } from "vitest";
import { parseRobotsTxt } from "@crawlpact/robots";
import { discoverRsl, evaluateRobotsContentSignals, validateRsl } from "@crawlpact/scanner";
import { RULESET_2026_07_2, RULESET_2026_10_1 } from "./ruleset";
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

describe("detectConflicts", () => {
  it("flags a blocked search crawler under maximum_ai_visibility", () => {
    const conflicts = detectConflicts(
      input({
        preset: "maximum_ai_visibility",
        crawlerEvaluations: [
          crawler({ purpose: "search", result: "blocked", matchedRule: "/", matchedLineNumber: 2 }),
        ],
      }),
    );
    expect(conflicts).toContainEqual(
      expect.objectContaining({ code: "SEARCH_VISIBILITY_CONFLICT" }),
    );
  });

  it("flags an allowed training crawler under allow_search_block_training", () => {
    const conflicts = detectConflicts(
      input({
        preset: "allow_search_block_training",
        crawlerEvaluations: [crawler({ purpose: "training", result: "allowed" })],
      }),
    );
    expect(conflicts).toContainEqual(
      expect.objectContaining({ code: "TRAINING_RESTRICTION_CONFLICT" }),
    );
  });

  it("does not flag an aligned crawler", () => {
    const conflicts = detectConflicts(
      input({
        preset: "maximum_ai_visibility",
        crawlerEvaluations: [crawler({ purpose: "search", result: "allowed" })],
      }),
    );
    expect(conflicts).toEqual([]);
  });

  it("flags a deprecated token in use", () => {
    const conflicts = detectConflicts(
      input({
        crawlerEvaluations: [crawler({ lifecycleStatus: "deprecated", result: "blocked" })],
      }),
    );
    expect(conflicts).toContainEqual(expect.objectContaining({ code: "DEPRECATED_TOKEN_IN_USE" }));
  });

  it("flags a missing replacement for a replaced token", () => {
    const conflicts = detectConflicts(
      input({
        crawlerEvaluations: [
          crawler({
            crawlerId: "old",
            lifecycleStatus: "replaced",
            replacementCrawlerId: "new",
            result: "blocked",
          }),
        ],
      }),
    );
    expect(conflicts).toContainEqual(
      expect.objectContaining({ code: "REPLACEMENT_TOKEN_MISSING" }),
    );
  });

  it("does not flag a missing replacement when the replacement already has a rule", () => {
    const conflicts = detectConflicts(
      input({
        crawlerEvaluations: [
          crawler({
            crawlerId: "old",
            lifecycleStatus: "replaced",
            replacementCrawlerId: "new",
            result: "blocked",
          }),
          crawler({ crawlerId: "new", result: "blocked" }),
        ],
      }),
    );
    expect(conflicts.some((c) => c.code === "REPLACEMENT_TOKEN_MISSING")).toBe(false);
  });

  it("flags unknown-purpose crawlers with a decision as needing review", () => {
    const conflicts = detectConflicts(
      input({ crawlerEvaluations: [crawler({ purpose: "unknown", result: "blocked" })] }),
    );
    expect(conflicts).toContainEqual(
      expect.objectContaining({ code: "UNKNOWN_PURPOSE_REQUIRES_REVIEW" }),
    );
  });

  it("flags a broad wildcard block", () => {
    const conflicts = detectConflicts(
      input({
        signals: {
          ...emptySignals(),
          robots: { ...emptySignals().robots, hasBroadWildcardBlock: true },
        },
      }),
    );
    expect(conflicts).toContainEqual(expect.objectContaining({ code: "BROAD_WILDCARD_OVERRIDE" }));
  });

  it("flags duplicate groups", () => {
    const conflicts = detectConflicts(
      input({
        signals: {
          ...emptySignals(),
          robots: { ...emptySignals().robots, hasDuplicateGroups: true },
        },
      }),
    );
    expect(conflicts).toContainEqual(
      expect.objectContaining({ code: "DUPLICATE_GROUP_UNEXPECTED_MATCH" }),
    );
  });

  it("flags RSL vs Content Signals disagreement on training (ruleset 2026.07.2)", () => {
    const conflicts = detectConflicts(
      input({
        rulesetVersion: RULESET_2026_07_2,
        signals: {
          ...emptySignals(),
          rsl: {
            discovered: true,
            permits: [],
            prohibits: ["training"],
            paymentTerms: [],
            unsupportedElements: [],
            issues: [],
            truncated: false,
          },
          contentSignals: { recognised: { "ai-train": "yes" }, unknownFields: {}, raw: "" },
        },
      }),
    );
    expect(conflicts).toContainEqual(
      expect.objectContaining({ code: "RSL_CONTENT_SIGNALS_DISAGREEMENT" }),
    );
  });

  it("is deterministic: identical input produces identical output", () => {
    const testInput = input({
      preset: "block_known_ai_crawlers",
      crawlerEvaluations: [crawler({ purpose: "training", result: "allowed" })],
    });
    expect(detectConflicts(testInput)).toEqual(detectConflicts(testInput));
  });
});

describe("detectConflicts — ruleset 2026.10.1 declaration conflicts", () => {
  const RSL_NO_TRAIN = `<rsl xmlns="https://rslstandard.org/rsl"><content url="/"><license><prohibits type="usage">ai-train</prohibits></license></content></rsl>`;
  const robotsWith = (text: string) => parseRobotsTxt(text);

  function declarationInput(robotsText: string, rslXml: string | null, retrieved = true) {
    const robots = robotsWith(robotsText);
    const discovery = discoverRsl({
      robots,
      linkHeader: null,
      htmlLinks: [],
      inlineRsl: null,
      baseUrl: "https://example.com/",
    });
    return input({
      rulesetVersion: RULESET_2026_10_1,
      signals: {
        ...emptySignals(),
        robotsContentSignals: evaluateRobotsContentSignals(robots),
        rsl10: { discovery, validation: rslXml ? validateRsl(rslXml) : null, retrieved },
      },
    });
  }

  it("flags robots.txt Content Signals ai-train=yes against an RSL licence prohibiting training", () => {
    const conflicts = detectConflicts(
      declarationInput(
        "License: https://example.com/license.xml\nUser-agent: *\nContent-Signal: ai-train=yes\nAllow: /\n",
        RSL_NO_TRAIN,
      ),
    );
    expect(conflicts.map((c) => c.code)).toEqual(["RSL_CONTENT_SIGNALS_DISAGREEMENT"]);
  });

  it("does not flag agreement between RSL and Content Signals", () => {
    const conflicts = detectConflicts(
      declarationInput(
        "License: https://example.com/license.xml\nUser-agent: *\nContent-Signal: ai-train=no\nAllow: /\n",
        RSL_NO_TRAIN,
      ),
    );
    expect(conflicts).toEqual([]);
  });

  it("never treats a robots.txt Allow as consent to a use", () => {
    // Training crawlers allowed to crawl + Content-Signal ai-train=no is a
    // coherent declaration (crawl permission ≠ use permission): no conflict.
    const conflicts = detectConflicts(
      declarationInput("User-agent: *\nContent-Signal: ai-train=no\nAllow: /\n", null),
    );
    expect(conflicts).toEqual([]);
  });

  it("does not flag an unspecified signal", () => {
    expect(detectConflicts(declarationInput("User-agent: *\nAllow: /\n", null))).toEqual([]);
  });

  it("flags ambiguous Content Signals declarations", () => {
    const conflicts = detectConflicts(
      declarationInput(
        "User-agent: *\nContent-Signal: ai-train=no\nContent-Signal: ai-train=yes\n",
        null,
      ),
    );
    expect(conflicts.map((c) => c.code)).toEqual(["CONTENT_SIGNALS_AMBIGUOUS"]);
  });

  it("flags a declared RSL licence that could not be retrieved", () => {
    const conflicts = detectConflicts(
      declarationInput(
        "License: https://example.com/license.xml\nUser-agent: *\nAllow: /\n",
        null,
        false,
      ),
    );
    expect(conflicts.map((c) => c.code)).toEqual(["RSL_DECLARATION_UNREACHABLE"]);
    expect(conflicts[0]!.evidence).toMatch(/robots.txt line 1/);
  });

  it("flags a non-conformant RSL licence", () => {
    const conflicts = detectConflicts(
      declarationInput(
        "License: https://example.com/license.xml\n",
        "<rsl><content url='/'/></rsl>",
      ),
    );
    expect(conflicts.map((c) => c.code)).toEqual(["RSL_DECLARATION_INVALID"]);
  });

  it("does not hold the legacy /.well-known location to RSL 1.0 discovery rules", () => {
    const conflicts = detectConflicts(declarationInput("User-agent: *\nAllow: /\n", null, false));
    expect(conflicts).toEqual([]);
  });
});
