import { describe, expect, it } from "vitest";
import { evaluateRobots, parseRobotsTxt } from "@crawlpact/robots";
import { buildFixPack, buildCoveragePaths, isFixPackStale } from "./fix-pack";
import type { FixPackInput } from "./fix-pack";
import { generateRecommendations } from "./recommendations";
import { fullProposedText } from "./diff";
import { RULESET_2026_12_1, RULESET_2026_12_2 } from "./ruleset";
import { TEST_CRAWLERS } from "./test-fixtures";

const rfc = { semantics: "rfc9309_2026_12" } as const;

function pack(currentText: string | null, overrides: Partial<FixPackInput> = {}) {
  return buildFixPack({
    currentText,
    currentLabel: currentText === null ? "missing" : "live_observed",
    currentStatusCode: currentText === null ? null : 200,
    preset: "allow_search_block_training",
    paths: ["/blog/"],
    maxPaths: 10,
    crawlers: TEST_CRAWLERS,
    registryVersion: "2026.09.1",
    rulesetVersion: RULESET_2026_12_1,
    ...overrides,
  });
}

function served(text: string, token: string, path: string) {
  return evaluateRobots(parseRobotsTxt(text), token, path, rfc).result;
}

describe("legacy append-only recommendations are not universally safe", () => {
  it("appending Disallow: / to a token with Allow: / does not block it (equal-specificity tie)", () => {
    const original = "User-agent: GPTBot\nAllow: /\n";
    const recommendation = generateRecommendations(
      [{ code: "TRAINING_RESTRICTION_CONFLICT", affectedCrawlerId: "c_gptbot" } as never],
      [{ crawlerId: "c_gptbot", userAgentToken: "GPTBot", operatorName: "OpenAI" } as never],
    );
    const proposed = fullProposedText(original, recommendation.proposedAdditions);
    expect(served(proposed, "GPTBot", "/")).toBe("allowed");
  });

  it("a newly explicit group loses wildcard restrictions entirely", () => {
    const proposed = "User-agent: *\nDisallow: /private/\n\nUser-agent: OAI-SearchBot\nAllow: /\n";
    expect(served(proposed, "OAI-SearchBot", "/private/x")).toBe("allowed");
  });
});

describe("buildFixPack", () => {
  it("blocks a training crawler with an existing Allow: / instead of appending a tied rule", async () => {
    const result = await pack(
      "User-agent: *\nDisallow: /private/\n\nUser-agent: GPTBot\nAllow: /\n",
    );
    expect(result.state).toBe("validated_in_simulation");
    expect(result.targets.map((t) => t.token).sort()).toEqual(
      ["CCBot", "ClaudeBot", "GPTBot", "Google-Extended"].sort(),
    );
    const text = result.proposal!.proposedText;
    for (const token of ["GPTBot", "ClaudeBot", "CCBot", "Google-Extended"]) {
      expect(served(text, token, "/")).toBe("blocked");
      expect(served(text, token, "/blog/")).toBe("blocked");
    }
    // No collateral: search and user-triggered crawlers keep /private/ restricted and / open.
    expect(served(text, "OAI-SearchBot", "/")).toBe("allowed");
    expect(served(text, "OAI-SearchBot", "/private/x")).toBe("blocked");
    expect(served(text, "*", "/private/x")).toBe("blocked");
    expect(result.validation.checks.every((c) => c.passed)).toBe(true);
    expect(result.traces.every((t) => t.classification !== "collateral_change")).toBe(true);
  });

  it("allowing a blocked search crawler keeps the wildcard's specific restrictions", async () => {
    const result = await pack(
      "User-agent: *\nDisallow: /\nDisallow: /private/\n\nUser-agent: GPTBot\nUser-agent: ClaudeBot\nUser-agent: CCBot\nUser-agent: Google-Extended\nDisallow: /\n",
      { preset: "allow_search_block_training", paths: ["/private/x"] },
    );
    const text = result.proposal!.proposedText;
    expect(served(text, "OAI-SearchBot", "/")).toBe("allowed");
    expect(served(text, "OAI-SearchBot", "/private/x")).toBe("blocked");
    expect(served(text, "PerplexityBot", "/")).toBe("allowed");
    // The wildcard fallback (ordinary search engines etc.) is untouched.
    expect(served(text, "*", "/")).toBe("blocked");
    expect(result.state).toBe("validated_in_simulation");
  });

  it("splits a token out of a shared group instead of changing its neighbours", async () => {
    // GPTBot shares a group with OAI-SearchBot; editing in place would block search too.
    const result = await pack("User-agent: GPTBot\nUser-agent: OAI-SearchBot\nAllow: /\n", {
      crawlers: TEST_CRAWLERS.filter((c) => ["GPTBot", "OAI-SearchBot"].includes(c.userAgentToken)),
    });
    const text = result.proposal!.proposedText;
    expect(served(text, "GPTBot", "/")).toBe("blocked");
    expect(served(text, "OAI-SearchBot", "/")).toBe("allowed");
    expect(result.state).toBe("validated_in_simulation");
  });

  it("merges duplicate user-agent groups when planning", async () => {
    const result = await pack(
      "User-agent: GPTBot\nAllow: /docs/\n\nUser-agent: gptbot\nAllow: /\n",
      {
        crawlers: TEST_CRAWLERS.filter((c) => c.userAgentToken === "GPTBot"),
      },
    );
    const text = result.proposal!.proposedText;
    expect(served(text, "GPTBot", "/")).toBe("blocked");
    expect(served(text, "GPTBot", "/docs/a")).toBe("blocked");
    expect(result.state).toBe("validated_in_simulation");
  });

  it("handles wildcard exceptions and anchored paths in coverage", () => {
    const coverage = buildCoveragePaths(
      ["/x"],
      [parseRobotsTxt("User-agent: *\nDisallow: /*.pdf$\nAllow: /public/*.pdf$\n")],
    );
    expect(coverage.paths).toEqual(
      expect.arrayContaining(["/", "/x", "/.pdf", "/x.pdf", "/x.pdfx", "/public/x.pdf"]),
    );
    expect(coverage.truncated).toBe(false);
  });

  it("lists open decisions next to a validated patch without downgrading it", async () => {
    const result = await pack("User-agent: *\nAllow: /\n");
    expect(result.state).toBe("validated_in_simulation");
    expect(result.manualReview.map((m) => m.token)).toContain("anthropic-ai");
  });

  it("never auto-targets deprecated tokens; asks for manual review instead", async () => {
    const result = await pack("User-agent: *\nAllow: /\n", {
      crawlers: TEST_CRAWLERS.filter((c) => c.userAgentToken === "anthropic-ai"),
    });
    expect(result.targets).toHaveLength(0);
    expect(result.manualReview[0]!.reason).toMatch(/deprecated/);
    expect(result.state).toBe("needs_manual_review");
  });

  it("requires an explicit owner decision under Publisher Protection", async () => {
    const result = await pack("User-agent: GPTBot\nDisallow: /\n", {
      preset: "publisher_protection",
      crawlers: TEST_CRAWLERS.filter((c) => c.userAgentToken === "OAI-SearchBot"),
    });
    expect(result.state).toBe("needs_manual_review");
    expect(result.manualReview[0]!.reason).toMatch(/explicit decision/);
  });

  it("is Needs manual review when the change sits inside a Cloudflare managed block", async () => {
    const text =
      "# BEGIN Cloudflare Managed content\nUser-Agent: *\nAllow: /\n\nUser-agent: OAI-SearchBot\nDisallow: /\n# END Cloudflare Managed Content\nUser-agent: *\nDisallow: /lp\n";
    const result = await pack(text, {
      crawlers: TEST_CRAWLERS.filter((c) => c.userAgentToken === "OAI-SearchBot"),
    });
    expect(result.providerManaged).not.toBeNull();
    expect(result.state).toBe("needs_manual_review");
    expect(result.destination).toBe("provider_managed_setting");
    expect(result.warnings.join(" ")).toMatch(/Cloudflare prepends it/);
  });

  it("is Needs manual review with no patch when the snapshot is unavailable", async () => {
    const missing = await pack(null);
    expect(missing.state).toBe("needs_manual_review");
    expect(missing.proposal).toBeNull();
    const error = await pack("User-agent: *\nDisallow:\n", { currentStatusCode: 503 });
    expect(error.state).toBe("needs_manual_review");
    const html = await pack("<!doctype html><title>404</title>");
    expect(html.state).toBe("needs_manual_review");
  });

  it("rejects an unsafe user-edited candidate that broadens other crawlers", async () => {
    const result = await pack("User-agent: *\nDisallow: /private/\n", {
      userCandidateText: "User-agent: *\nAllow: /\n",
      crawlers: TEST_CRAWLERS.filter((c) => c.userAgentToken === "OAI-SearchBot"),
    });
    expect(result.state).toBe("rejected_unsafe");
    expect(result.traces.some((t) => t.classification === "collateral_change")).toBe(true);
  });

  it("reports no change needed when nothing is misaligned", async () => {
    const result = await pack(
      "User-agent: GPTBot\nUser-agent: ClaudeBot\nUser-agent: CCBot\nUser-agent: Google-Extended\nDisallow: /\n\nUser-agent: *\nAllow: /\n",
      { crawlers: TEST_CRAWLERS.filter((c) => c.lifecycleStatus === "active") },
    );
    expect(result.targets).toHaveLength(0);
    expect(result.proposal).toBeNull();
    expect(result.state).toBe("validated_in_simulation");
  });

  it("every validated pack carries passing evidence, coverage, warnings and rollback", async () => {
    const result = await pack("User-agent: *\nAllow: /\n");
    expect(result.state).toBe("validated_in_simulation");
    expect(result.validation.coverage.cells).toBeGreaterThan(0);
    expect(result.validation.checks.length).toBeGreaterThanOrEqual(4);
    expect(result.validation.candidateHash).toMatch(/^[0-9a-f]{64}$/);
    expect(result.warnings.join(" ")).toMatch(/has not changed your site/);
    expect(result.rollback.length).toBeGreaterThan(0);
    expect(result.recipes.map((r) => r.id)).toEqual([
      "generic",
      "cloudflare",
      "wordpress",
      "vercel",
      "astro",
    ]);
    expect(JSON.stringify(result).toLowerCase()).not.toContain("verified live");
  });

  it("marks a saved pack stale when the observed source changes", async () => {
    const result = await pack("User-agent: *\nAllow: /\n");
    expect(isFixPackStale(result, result.validation.sourceHash)).toBe(false);
    expect(isFixPackStale(result, "0".repeat(64))).toBe(true);
  });

  it("is deterministic", async () => {
    const a = await pack("User-agent: *\nDisallow: /private/\n");
    const b = await pack("User-agent: *\nDisallow: /private/\n");
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe("buildFixPack — Applebot's documented Googlebot fallback (ruleset 2026.12.2)", () => {
  const applebotOnly = [
    {
      id: "c_applebot",
      name: "Applebot",
      operatorName: "Apple",
      userAgentToken: "Applebot",
      purpose: "search" as const,
      lifecycleStatus: "active" as const,
    },
  ];
  const current = "User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nAllow: /\n";

  it("targets Applebot because it follows the Googlebot group, and leaves Googlebot alone", async () => {
    const result = await pack(current, {
      preset: "maximum_ai_visibility",
      crawlers: applebotOnly,
      rulesetVersion: RULESET_2026_12_2,
    });
    expect(result.semantics).toBe("rfc9309_2026_12b");
    expect(result.targets.map((target) => target.token)).toEqual(["Applebot"]);
    const proposed = result.proposal!.proposedText;
    const b = { semantics: "rfc9309_2026_12b" } as const;
    expect(evaluateRobots(parseRobotsTxt(proposed), "Applebot", "/", b).result).toBe("allowed");
    expect(evaluateRobots(parseRobotsTxt(proposed), "Googlebot", "/", b).result).toBe("blocked");
  });

  it("under 2026.12.1 Applebot follows * and needs no change (replay)", async () => {
    const result = await pack(current, {
      preset: "maximum_ai_visibility",
      crawlers: applebotOnly,
      rulesetVersion: RULESET_2026_12_1,
    });
    expect(result.semantics).toBe("rfc9309_2026_12");
    expect(result.targets).toEqual([]);
  });
});
