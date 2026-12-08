import { describe, expect, it } from "vitest";
import { parseRobotsTxt } from "./parser";
import { evaluateRobots } from "./evaluator";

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
