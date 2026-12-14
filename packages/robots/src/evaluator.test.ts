import { describe, expect, it } from "vitest";
import { parseRobotsTxt } from "./parser";
import { evaluateRobots, findApplicableGroups, selectApplicableGroups } from "./evaluator";
import type { RobotsSemantics } from "./evaluator";
import { listUserAgentFallbacks, userAgentFallbackFor } from "./user-agent-fallbacks";

function evaluate(text: string, token: string, path: string) {
  return evaluateRobots(parseRobotsTxt(text), token, path);
}

describe("evaluateRobots", () => {
  it("returns no_explicit_rule when no group applies", () => {
    const result = evaluate("User-agent: GPTBot\nDisallow: /\n", "ClaudeBot", "/anything");
    expect(result.result).toBe("no_explicit_rule");
  });

  it("falls back to the wildcard group when no exact match exists", () => {
    const result = evaluate("User-agent: *\nDisallow: /admin\n", "GPTBot", "/admin/x");
    expect(result.result).toBe("blocked");
    expect(result.lineNumber).toBe(2);
  });

  it("prefers an exact-match group over the wildcard group", () => {
    const result = evaluate(
      "User-agent: *\nDisallow: /\nUser-agent: GPTBot\nAllow: /\n",
      "GPTBot",
      "/anything",
    );
    expect(result.result).toBe("allowed");
  });

  it("allows a path with no matching rule (default allow)", () => {
    const result = evaluate("User-agent: *\nDisallow: /admin\n", "*", "/public");
    expect(result.result).toBe("allowed");
    expect(result.matchedRule).toBeNull();
  });

  it("picks the longest (most specific) matching rule", () => {
    const result = evaluate(
      "User-agent: *\nDisallow: /admin\nAllow: /admin/public\n",
      "*",
      "/admin/public/page",
    );
    expect(result.result).toBe("allowed");
    expect(result.matchedRule).toMatchObject({ pattern: "/admin/public" });
  });

  it("resolves an equal-length tie in favour of Allow", () => {
    const result = evaluate("User-agent: *\nDisallow: /x\nAllow: /x\n", "*", "/x");
    expect(result.result).toBe("allowed");
  });

  it("supports wildcard (*) within a path pattern", () => {
    const result = evaluate("User-agent: *\nDisallow: /*.pdf\n", "*", "/files/report.pdf");
    expect(result.result).toBe("blocked");
  });

  it("supports end-anchored ($) patterns", () => {
    const result = evaluate("User-agent: *\nDisallow: /file$\n", "*", "/file");
    expect(result.result).toBe("blocked");
  });

  it("does not match an end-anchored pattern against a longer path", () => {
    const result = evaluate("User-agent: *\nDisallow: /file$\n", "*", "/file2");
    expect(result.result).toBe("allowed");
  });

  it("combines rules from duplicate groups for the same token (RFC 9309 §2.2.1)", () => {
    const result = evaluate(
      "User-agent: GPTBot\nDisallow: /a\nUser-agent: GPTBot\nDisallow: /b\n",
      "GPTBot",
      "/b/page",
    );
    expect(result.result).toBe("blocked");
    expect(result.matchedRule).toMatchObject({ pattern: "/b" });
  });

  it("matches user-agent tokens case-insensitively", () => {
    const result = evaluate("User-agent: gptbot\nDisallow: /\n", "GPTBot", "/x");
    expect(result.result).toBe("blocked");
  });

  it("returns no_explicit_rule for an entirely empty robots.txt", () => {
    const result = evaluate("", "GPTBot", "/x");
    expect(result.result).toBe("no_explicit_rule");
  });

  it("includes a plain-language explanation in every trace", () => {
    const result = evaluate("User-agent: *\nDisallow: /admin\n", "*", "/admin");
    expect(result.explanation.length).toBeGreaterThan(0);
  });
});

describe("evaluateRobots — rfc9309_2026_12 semantics (ruleset 2026.12.1)", () => {
  const rfc = { semantics: "rfc9309_2026_12" } as const;
  const run = (text: string, token: string, path: string) =>
    evaluateRobots(parseRobotsTxt(text), token, path, rfc);

  it("treats an empty Disallow as no rule (allow everything)", () => {
    expect(run("User-agent: *\nDisallow:\n", "GPTBot", "/").result).toBe("allowed");
    expect(run("User-agent: *\nDisallow:\n", "GPTBot", "/").matchedRule).toBeNull();
  });

  it("legacy semantics keep the historical empty-Disallow behaviour for replay", () => {
    expect(evaluate("User-agent: *\nDisallow:\n", "GPTBot", "/").result).toBe("blocked");
  });

  it("ignores an empty Allow so it cannot override a real Disallow", () => {
    expect(run("User-agent: *\nAllow:\nDisallow: /a\n", "GPTBot", "/a").result).toBe("blocked");
  });

  it("normalises percent-encoding on both sides", () => {
    expect(run("User-agent: *\nDisallow: /%7Euser\n", "x", "/~user").result).toBe("blocked");
    expect(run("User-agent: *\nDisallow: /~user\n", "x", "/%7euser").result).toBe("blocked");
    expect(run("User-agent: *\nDisallow: /café\n", "x", "/caf%C3%A9").result).toBe("blocked");
  });

  it("does not decode reserved characters into separators", () => {
    expect(run("User-agent: *\nDisallow: /a/b\n", "x", "/a%2Fb").result).toBe("allowed");
  });

  it("lets a more specific Disallow beat a broad Allow", () => {
    const text = "User-agent: *\nAllow: /\nDisallow: /private/\n";
    expect(run(text, "GPTBot", "/private/x").result).toBe("blocked");
    expect(run(text, "GPTBot", "/public").result).toBe("allowed");
  });

  it("resolves an equal-specificity tie to Allow", () => {
    expect(run("User-agent: GPTBot\nAllow: /\nDisallow: /\n", "GPTBot", "/x").result).toBe(
      "allowed",
    );
  });

  it("merges every group naming the token, ignoring the wildcard group", () => {
    const text =
      "User-agent: *\nDisallow: /private/\nUser-agent: GPTBot\nDisallow: /a\nUser-agent: gptbot\nDisallow: /b\n";
    expect(run(text, "GPTBot", "/b/1").result).toBe("blocked");
    expect(run(text, "GPTBot", "/private/1").result).toBe("allowed");
  });

  it("handles a BOM, comments and query strings", () => {
    const text = "﻿User-agent: *  # all\nDisallow: /*?session=  # tracking\n";
    expect(run(text, "x", "/page?session=1").result).toBe("blocked");
    expect(run(text, "x", "/page").result).toBe("allowed");
  });

  it("treats an empty path as the root", () => {
    expect(run("User-agent: *\nDisallow: /\n", "x", "").result).toBe("blocked");
  });
});

describe("evaluateRobots — rfc9309_2026_12b semantics (ruleset 2026.12.2)", () => {
  const run = (text: string, token: string, path: string, semantics: RobotsSemantics) =>
    evaluateRobots(parseRobotsTxt(text), token, path, { semantics });
  const B = "rfc9309_2026_12b" as const;
  const A = "rfc9309_2026_12" as const;

  describe("operator-documented User-agent fallback (Applebot → Googlebot)", () => {
    it("Applebot follows a Googlebot group when no group names Applebot (repro C31)", () => {
      const text = "User-agent: Googlebot\nDisallow: /\n";
      const trace = run(text, "Applebot", "/", B);
      expect(trace.result).toBe("blocked");
      expect(trace.lineNumber).toBe(2);
      expect(trace.applicableGroupUserAgents).toEqual(["Googlebot"]);
      expect(trace.explanation).toContain(
        "Applebot follows the Googlebot group (Apple-documented fallback",
      );
      expect(trace.explanation).toContain("https://support.apple.com/en-us/119829");
    });

    it("uses the Googlebot group before the * group (repro C30)", () => {
      const text = "User-agent: *\nAllow: /\n\nUser-agent: Googlebot\nDisallow: /\n";
      expect(run(text, "Applebot", "/", B).result).toBe("blocked");
    });

    it("allows Applebot on an 'allow Google only' file", () => {
      const text = "User-agent: Googlebot\nAllow: /\n\nUser-agent: *\nDisallow: /\n";
      const trace = run(text, "Applebot", "/", B);
      expect(trace.result).toBe("allowed");
      expect(trace.explanation).toMatch(/^Applebot follows the Googlebot group/);
    });

    it("states the fallback when the Googlebot group has no matching rule", () => {
      const text = "User-agent: Googlebot\nDisallow: /private/\n\nUser-agent: *\nDisallow: /\n";
      const trace = run(text, "Applebot", "/", B);
      expect(trace.result).toBe("allowed");
      expect(trace.matchedRule).toBeNull();
      expect(trace.explanation).toMatch(/^Applebot follows the Googlebot group/);
    });

    it("does not apply when a group names Applebot", () => {
      const text = "User-agent: Googlebot\nDisallow: /\n\nUser-agent: Applebot\nAllow: /\n";
      const trace = run(text, "Applebot", "/", B);
      expect(trace.result).toBe("allowed");
      expect(trace.applicableGroupUserAgents).toEqual(["Applebot"]);
      expect(trace.explanation).not.toContain("fallback");
    });

    it("matches tokens case-insensitively", () => {
      const text = "user-agent: GOOGLEBOT\nDisallow: /\n";
      expect(run(text, "applebot", "/", B).result).toBe("blocked");
      expect(run(text, "APPLEBOT", "/", B).result).toBe("blocked");
    });

    it("Applebot-Extended does not inherit Applebot's fallback", () => {
      const text = "User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nAllow: /\n";
      const trace = run(text, "Applebot-Extended", "/", B);
      expect(trace.result).toBe("allowed");
      expect(trace.applicableGroupUserAgents).toEqual(["*"]);
      expect(run("User-agent: Googlebot\nDisallow: /\n", "Applebot-Extended", "/", B).result).toBe(
        "no_explicit_rule",
      );
    });

    it("does not let a Googlebot-Image or Googlebot-News group stand in for Googlebot", () => {
      const text = "User-agent: Googlebot-Image\nDisallow: /\n\nUser-agent: *\nAllow: /\n";
      expect(run(text, "Applebot", "/", B).applicableGroupUserAgents).toEqual(["*"]);
    });

    it("other crawlers are unaffected", () => {
      const text = "User-agent: Googlebot\nDisallow: /\n";
      expect(run(text, "GPTBot", "/", B).result).toBe("no_explicit_rule");
    });

    it("2026.12.1 semantics (rfc9309_2026_12) and legacy semantics are unchanged", () => {
      expect(run("User-agent: Googlebot\nDisallow: /\n", "Applebot", "/", A).result).toBe(
        "no_explicit_rule",
      );
      const withStar = "User-agent: *\nAllow: /\n\nUser-agent: Googlebot\nDisallow: /\n";
      expect(run(withStar, "Applebot", "/", A).result).toBe("allowed");
      expect(run(withStar, "Applebot", "/", "legacy_2026_07").result).toBe("allowed");
      expect(run(withStar, "Applebot", "/", A).explanation).not.toContain("fallback");
    });

    it("findApplicableGroups keeps its pre-2026.12.2 behaviour by default", () => {
      const parsed = parseRobotsTxt(
        "User-agent: *\nAllow: /\n\nUser-agent: Googlebot\nDisallow: /\n",
      );
      expect(findApplicableGroups(parsed.groups, "Applebot")[0]!.userAgents).toEqual(["*"]);
      expect(findApplicableGroups(parsed.groups, "Applebot", A)[0]!.userAgents).toEqual(["*"]);
      expect(findApplicableGroups(parsed.groups, "Applebot", B)[0]!.userAgents).toEqual([
        "Googlebot",
      ]);
      expect(selectApplicableGroups(parsed.groups, "Applebot", B).via).toBe("fallback");
      expect(selectApplicableGroups(parsed.groups, "Googlebot", B).via).toBe("token");
    });

    it("keeps the fallback table in one governed place with its source", () => {
      const table = listUserAgentFallbacks();
      expect([...table.keys()]).toEqual(["applebot"]);
      const applebot = userAgentFallbackFor("Applebot")!;
      expect(applebot.fallbackTokens).toEqual(["googlebot"]);
      expect(applebot.sourceUrl).toBe("https://support.apple.com/en-us/119829");
      expect(applebot.sourcePublished).toBe("2026-09-04");
      expect(userAgentFallbackFor("Applebot-Extended")).toBeNull();
      expect(userAgentFallbackFor("constructor")).toBeNull();
    });
  });

  describe("$ counts toward rule specificity (parity with Google's parser)", () => {
    it("Disallow: /$ beats Allow: / at / (repro C3)", () => {
      const text = "User-agent: *\nDisallow: /$\nAllow: /\n";
      expect(run(text, "GPTBot", "/", B).result).toBe("blocked");
      expect(run(text, "GPTBot", "/page", B).result).toBe("allowed");
    });

    it("Disallow: /page$ beats Allow: /page at /page (repro C4)", () => {
      const text = "User-agent: *\nDisallow: /page$\nAllow: /page\n";
      expect(run(text, "GPTBot", "/page", B).result).toBe("blocked");
      expect(run(text, "GPTBot", "/page2", B).result).toBe("allowed");
    });

    it("keeps Google's documented mirror case: Allow: /$ beats Disallow: / at /", () => {
      const text = "User-agent: *\nAllow: /$\nDisallow: /\n";
      expect(run(text, "GPTBot", "/", B).result).toBe("allowed");
      expect(run(text, "GPTBot", "/x", B).result).toBe("blocked");
    });

    it("2026.12.1 semantics keep the tie-to-Allow result (replay)", () => {
      expect(run("User-agent: *\nDisallow: /$\nAllow: /\n", "GPTBot", "/", A).result).toBe(
        "allowed",
      );
      expect(run("User-agent: *\nDisallow: /page$\nAllow: /page\n", "x", "/page", A).result).toBe(
        "allowed",
      );
      expect(
        run("User-agent: *\nDisallow: /$\nAllow: /\n", "GPTBot", "/", "legacy_2026_07").result,
      ).toBe("allowed");
    });
  });

  it("keeps every 2026.12.1 matching rule (empty Disallow, percent-encoding)", () => {
    expect(run("User-agent: *\nDisallow:\n", "GPTBot", "/", B).result).toBe("allowed");
    expect(run("User-agent: *\nDisallow: /%7Euser\n", "x", "/~user", B).result).toBe("blocked");
  });
});
