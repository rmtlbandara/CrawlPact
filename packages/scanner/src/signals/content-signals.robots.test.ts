import { describe, expect, it } from "vitest";
import { parseRobotsTxt } from "@crawlpact/robots";
import {
  describeSignalValue,
  evaluateRobotsContentSignals,
  parseContentSignals,
} from "./content-signals";

const evaluate = (text: string) => evaluateRobotsContentSignals(parseRobotsTxt(text));

// Verbatim shape of Cloudflare's managed robots.txt (developers.cloudflare.com
// /bots/additional-configurations/managed-robots-txt/, re-read 2026-10-15).
const CLOUDFLARE_MANAGED = `# BEGIN Cloudflare Managed content
User-Agent: *
Content-signal: search=yes, ai-train=no, use=reference
Allow: /

User-agent: GPTBot
Disallow: /
# END Cloudflare Managed Content
`;

describe("evaluateRobotsContentSignals", () => {
  it("reads Cloudflare's managed robots.txt example per group", () => {
    const result = evaluate(CLOUDFLARE_MANAGED);
    expect(result.declarations).toHaveLength(1);
    expect(result.wildcard?.signals).toEqual({ search: "yes", "ai-train": "no" });
    expect(result.wildcard?.evidenceLines).toEqual({ search: [3], "ai-train": [3] });
    expect(result.wildcard?.useExtension).toEqual({
      value: "reference",
      recognised: true,
      lineNumber: 3,
    });
    expect(result.issues.map((i) => i.code)).toEqual(["TESTING_EXTENSION"]);
    // The GPTBot group declares no Content-Signal, so no group entry exists for it.
    expect(result.groups).toHaveLength(1);
  });

  it("reads the Content Signals Policy blog example (search=yes, ai-train=no) under User-Agent: *", () => {
    const result = evaluate("User-Agent: *\nContent-Signal: search=yes, ai-train=no\nAllow: /\n");
    expect(result.wildcard?.signals).toEqual({ search: "yes", "ai-train": "no" });
    expect(result.wildcard?.signals["ai-input"]).toBeUndefined();
    expect(result.issues).toEqual([]);
  });

  it("treats an omitted signal as unspecified, never as a block or as consent", () => {
    const result = evaluate("User-agent: *\nContent-Signal: ai-train=no\n");
    expect(result.wildcard?.signals.search).toBeUndefined();
    expect(describeSignalValue(result.wildcard?.signals.search)).toMatch(/Unspecified/);
    expect(describeSignalValue("no")).toMatch(/not permitted/);
  });

  it("returns no declarations for a robots.txt without Content-Signal lines", () => {
    const result = evaluate("User-agent: *\nDisallow: /private/\n");
    expect(result.declarations).toEqual([]);
    expect(result.wildcard).toBeNull();
    expect(result.issues).toEqual([]);
  });

  it("scopes signals to each group separately", () => {
    const result = evaluate(
      "User-agent: *\nContent-Signal: search=yes, ai-input=yes, ai-train=no\nAllow: /\n\nUser-agent: ExampleBot\nContent-Signal: ai-input=no\nDisallow: /\n",
    );
    expect(result.groups).toHaveLength(2);
    expect(result.wildcard?.signals).toEqual({
      search: "yes",
      "ai-input": "yes",
      "ai-train": "no",
    });
    const named = result.groups.find((g) => !g.isWildcard)!;
    expect(named.userAgents).toEqual(["ExampleBot"]);
    expect(named.signals).toEqual({ "ai-input": "no" });
  });

  it("assigns a Content-Signal line after a group's rules to that group (RFC 9309 grouping)", () => {
    const result = evaluate("User-agent: *\nAllow: /\nContent-Signal: ai-train=no\n");
    expect(result.wildcard?.signals).toEqual({ "ai-train": "no" });
  });

  it("warns when a line is detached from its group by blank or comment lines (Cloudflare's own robots.txt shape)", () => {
    const result = evaluate(
      "User-agent: *\nAllow: /\n\nUser-agent: GPTBot\nAllow: /\n\n# Content Signals\nContent-Signal: ai-train=yes, search=yes, ai-input=yes\n",
    );
    expect(result.groups[0]!.userAgents).toEqual(["GPTBot"]);
    expect(result.wildcard).toBeNull();
    expect(result.issues.map((i) => i.code)).toEqual(["DETACHED_FROM_GROUP"]);
  });

  it("does not warn for a line directly under its group's rules", () => {
    expect(evaluate("User-agent: *\nAllow: /\nContent-Signal: ai-train=no\n").issues).toEqual([]);
  });

  it("applies one Content-Signal to every user agent of a multi-agent group", () => {
    const result = evaluate(
      "User-agent: BotA\nUser-agent: BotB\nContent-Signal: ai-train=no\nDisallow: /\n",
    );
    expect(result.groups[0]!.userAgents).toEqual(["BotA", "BotB"]);
  });

  it("flags a declaration before any User-agent line and applies it to no group", () => {
    const result = evaluate("Content-Signal: ai-train=no\nUser-agent: *\nAllow: /\n");
    expect(result.declarations[0]!.scope).toBe("global");
    expect(result.wildcard).toBeNull();
    expect(result.issues.map((i) => i.code)).toContain("OUTSIDE_GROUP");
  });

  it("marks contradictory values across repeated directives in one group as conflicting", () => {
    const result = evaluate(
      "User-agent: *\nContent-Signal: ai-train=no\nContent-Signal: ai-train=yes\nAllow: /\n",
    );
    expect(result.wildcard?.signals["ai-train"]).toBe("conflicting");
    expect(result.wildcard?.evidenceLines["ai-train"]).toEqual([2, 3]);
    expect(result.issues.map((i) => i.code)).toContain("CONFLICTING_VALUES");
  });

  it("keeps a consistent value when the same signal is repeated with the same value", () => {
    const result = evaluate(
      "User-agent: *\nContent-Signal: ai-train=no\nContent-Signal: ai-train=no\n",
    );
    expect(result.wildcard?.signals["ai-train"]).toBe("no");
    expect(result.issues).toEqual([]);
  });

  it("reports a duplicate key on one line", () => {
    const result = evaluate("User-agent: *\nContent-Signal: ai-train=no, ai-train=no\n");
    expect(result.issues.map((i) => i.code)).toContain("DUPLICATE_KEY");
  });

  it("reads keys and values case-insensitively, with whitespace, and notes the non-canonical form", () => {
    const result = evaluate("user-agent: *\ncontent-SIGNAL:   Search = YES ,  AI-Train=No\n");
    expect(result.wildcard?.signals).toEqual({ search: "yes", "ai-train": "no" });
    expect(result.issues.filter((i) => i.code === "NON_CANONICAL_CASE")).toHaveLength(2);
    expect(result.issues.every((i) => i.severity === "info")).toBe(true);
  });

  it("treats values other than yes/no as unspecified with a warning", () => {
    const result = evaluate("User-agent: *\nContent-Signal: search=maybe, ai-train=no\n");
    expect(result.wildcard?.signals).toEqual({ "ai-train": "no" });
    expect(result.issues.find((i) => i.code === "INVALID_VALUE")?.severity).toBe("warning");
  });

  it("preserves unknown keys without interpreting them", () => {
    const result = evaluate("User-agent: *\nContent-Signal: ai-train=no, future-use=yes\n");
    expect(result.wildcard?.unknownKeys).toEqual({ "future-use": "yes" });
    expect(result.issues.map((i) => i.code)).toContain("UNKNOWN_KEY");
  });

  it("reports an unrecognised value for the testing-stage use extension", () => {
    const result = evaluate("User-agent: *\nContent-Signal: use=everything\n");
    expect(result.wildcard?.useExtension).toEqual({
      value: "everything",
      recognised: false,
      lineNumber: 2,
    });
    expect(result.issues[0]!.message).toMatch(/not one of the values/);
  });

  it("reports malformed pairs and empty directives", () => {
    expect(
      evaluate("User-agent: *\nContent-Signal: search, =no, ai-train=\n").issues.map((i) => i.code),
    ).toEqual(["MALFORMED_PAIR", "MALFORMED_PAIR", "MALFORMED_PAIR"]);
    // An empty value is already malformed at the robots.txt layer; it still yields a declaration.
    expect(evaluate("User-agent: *\nContent-Signal:\n").issues.map((i) => i.code)).toEqual([
      "EMPTY_DIRECTIVE",
    ]);
  });

  it("ignores Content-Signal text inside comments", () => {
    const result = evaluate("# Content-Signal: ai-train=yes\nUser-agent: *\nAllow: /\n");
    expect(result.declarations).toEqual([]);
  });

  it("strips an inline comment from the directive value", () => {
    const result = evaluate("User-agent: *\nContent-Signal: ai-train=no # keep search\n");
    expect(result.wildcard?.signals).toEqual({ "ai-train": "no" });
  });

  it("does not let Content-Signal change Allow/Disallow grouping", () => {
    const parsed = parseRobotsTxt(
      "User-agent: *\nContent-Signal: ai-train=no\nDisallow: /x\nUser-agent: B\nDisallow: /\n",
    );
    expect(parsed.groups.map((g) => g.userAgents)).toEqual([["*"], ["B"]]);
    expect(parsed.groups[0]!.rules).toHaveLength(1);
  });
});

describe("parseContentSignals (legacy header transport, unchanged)", () => {
  it("still parses a header value the way ruleset 2026.07.2 did", () => {
    expect(parseContentSignals("search=yes, ai-train=no")).toEqual({
      recognised: { search: "yes", "ai-train": "no" },
      unknownFields: {},
      raw: "search=yes, ai-train=no",
    });
  });
});

describe("contentSignalsForToken (Content Signals v2, SRS §41.1)", () => {
  // Re-imported locally so this block stays self-contained.
  const resolve = async (text: string, token: string) => {
    const { contentSignalsForToken } = await import("./content-signals");
    const parsed = parseRobotsTxt(text);
    return contentSignalsForToken(parsed, evaluateRobotsContentSignals(parsed), token);
  };

  it("uses the token's own group, with line provenance", async () => {
    const r = await resolve(
      "User-agent: *\nContent-signal: search=yes\nAllow: /\n\nUser-agent: GPTBot\nContent-signal: ai-train=no\nDisallow: /\n",
      "gptbot",
    );
    expect(r.scope).toBe("exact_group");
    expect(r.signals).toEqual({ "ai-train": "no" });
    expect(r.evidenceLines).toEqual([6]);
  });

  it("falls back to the wildcard group for a token without a group of its own", async () => {
    const r = await resolve(
      "User-agent: *\nContent-signal: search=yes, ai-train=no, use=reference\nAllow: /",
      "AnyBot",
    );
    expect(r.scope).toBe("wildcard_group");
    expect(r.signals).toEqual({ search: "yes", "ai-train": "no" });
    expect(r.signals["ai-input"]).toBeUndefined(); // absence = not declared, never "no"
    expect(r.useExtension?.value).toBe("reference");
  });

  it("is ambiguous when the token's own group declares nothing but the wildcard group does", async () => {
    const r = await resolve(
      "User-agent: *\nContent-signal: ai-train=no\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /private/\n",
      "GPTBot",
    );
    expect(r.scope).toBe("ambiguous");
    expect(r.signals).toEqual({});
    expect(r.wildcardSignals).toEqual({ "ai-train": "no" });
  });

  it("treats consecutive User-agent lines with no rule between them as one group (RFC 9309 §2.1)", async () => {
    const r = await resolve(
      "User-agent: *\nContent-signal: search=yes\nUser-agent: GPTBot\nDisallow: /\n",
      "GPTBot",
    );
    expect(r.scope).toBe("exact_group");
    expect(r.signals).toEqual({ search: "yes" });
  });

  it("is not declared when no group carries signals", async () => {
    const r = await resolve("User-agent: *\nDisallow: /x\n", "GPTBot");
    expect(r.scope).toBe("not_declared");
    expect(r.signals).toEqual({});
  });
});
