import { describe, expect, it } from "vitest";
import { evaluateScenario, normalizeScenarioPaths, ScenarioInputError } from "./scenario";
import type { RegistryCrawlerInput, ScenarioInput } from "./scenario";
import { RULESET_2026_10_1, RULESET_2026_12_1 } from "./ruleset";

export const TEST_CRAWLERS: RegistryCrawlerInput[] = [
  {
    id: "c_gptbot",
    name: "GPTBot",
    operatorName: "OpenAI",
    userAgentToken: "GPTBot",
    purpose: "training",
    lifecycleStatus: "active",
  },
  {
    id: "c_oai",
    name: "OAI-SearchBot",
    operatorName: "OpenAI",
    userAgentToken: "OAI-SearchBot",
    purpose: "search",
    lifecycleStatus: "active",
  },
  {
    id: "c_claude",
    name: "ClaudeBot",
    operatorName: "Anthropic",
    userAgentToken: "ClaudeBot",
    purpose: "training",
    lifecycleStatus: "active",
  },
  {
    id: "c_ccbot",
    name: "CCBot",
    operatorName: "Common Crawl",
    userAgentToken: "CCBot",
    purpose: "training",
    lifecycleStatus: "active",
  },
  {
    id: "c_gext",
    name: "Google-Extended",
    operatorName: "Google",
    userAgentToken: "Google-Extended",
    purpose: "training",
    lifecycleStatus: "active",
  },
  {
    id: "c_pplx",
    name: "PerplexityBot",
    operatorName: "Perplexity",
    userAgentToken: "PerplexityBot",
    purpose: "search",
    lifecycleStatus: "active",
  },
  {
    id: "c_user",
    name: "ChatGPT-User",
    operatorName: "OpenAI",
    userAgentToken: "ChatGPT-User",
    purpose: "user_triggered",
    lifecycleStatus: "active",
  },
  {
    id: "c_old",
    name: "anthropic-ai",
    operatorName: "Anthropic",
    userAgentToken: "anthropic-ai",
    purpose: "training",
    lifecycleStatus: "deprecated",
  },
];

function input(overrides: Partial<ScenarioInput> = {}): ScenarioInput {
  return {
    current: { text: "User-agent: *\nDisallow: /private/\n", label: "user_supplied" },
    candidate: { text: "User-agent: *\nDisallow: /private/\n\nUser-agent: GPTBot\nDisallow: /\n" },
    preset: "allow_search_block_training",
    paths: ["/private/doc", "/blog/"],
    crawlers: TEST_CRAWLERS,
    registryVersion: "2026.09.1",
    rulesetVersion: RULESET_2026_12_1,
    maxPaths: 10,
    ...overrides,
  };
}

const cell = (result: Awaited<ReturnType<typeof evaluateScenario>>, token: string, path: string) =>
  result.rows.find((row) => row.crawler.userAgentToken === token && row.path === path)!;

describe("evaluateScenario", () => {
  it("is deterministic: identical inputs give identical results and hashes", async () => {
    const a = await evaluateScenario(input());
    const b = await evaluateScenario(input());
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.inputHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("changes the input hash when the pinned ruleset or paths change", async () => {
    const a = await evaluateScenario(input());
    const b = await evaluateScenario(input({ rulesetVersion: RULESET_2026_10_1 }));
    const c = await evaluateScenario(input({ paths: ["/blog/"] }));
    expect(new Set([a.inputHash, b.inputHash, c.inputHash]).size).toBe(3);
  });

  it("a broad Allow: / cannot override a more specific Disallow: /private/", async () => {
    const result = await evaluateScenario(
      input({ candidate: { text: "User-agent: *\nAllow: /\nDisallow: /private/\n" } }),
    );
    expect(cell(result, "GPTBot", "/private/doc").candidate.result).toBe("blocked");
    expect(cell(result, "GPTBot", "/blog/").candidate.result).toBe("allowed");
  });

  it("classifies targeted changes and leaves other crawlers unchanged", async () => {
    const result = await evaluateScenario(input());
    expect(cell(result, "GPTBot", "/").change).toBe("newly_blocked");
    expect(cell(result, "OAI-SearchBot", "/").change).toBe("unchanged");
    expect(result.summary.crawlersChanged).toBe(1);
  });

  it("adds the mandatory root path and counts it toward the path limit", () => {
    expect(normalizeScenarioPaths(["/a", "/b"], 3)).toEqual(["/", "/a", "/b"]);
    expect(() => normalizeScenarioPaths(["/a", "/b", "/c"], 3)).toThrow(ScenarioInputError);
  });

  it("enforces the 3/10/25/50 tier path limits and the absolute ceiling", () => {
    const paths = Array.from({ length: 60 }, (_, i) => `/p${i}`);
    for (const limit of [3, 10, 25, 50]) {
      expect(normalizeScenarioPaths(paths.slice(0, limit - 1), limit)).toHaveLength(limit);
      expect(() => normalizeScenarioPaths(paths.slice(0, limit), limit)).toThrow(/test path/);
    }
    expect(() => normalizeScenarioPaths(paths.slice(0, 55), 500)).toThrow(/50 test paths/);
  });

  it("rejects cross-origin, protocol-relative and unsafe paths", () => {
    for (const bad of [
      "https://evil.example/",
      "//evil.example/x",
      "relative",
      "/a b",
      "/x#frag",
      "/\u0000",
    ]) {
      expect(() => normalizeScenarioPaths([bad], 10)).toThrow(ScenarioInputError);
    }
  });

  it("never treats an unknown baseline as allowed", async () => {
    const result = await evaluateScenario(input({ current: { text: null, label: "missing" } }));
    const row = cell(result, "GPTBot", "/");
    expect(row.current.result).toBe("unknown");
    expect(row.change).toBe("unknown_baseline");
    expect(result.summary.misalignedBefore).toBeNull();
    expect(result.warnings.join(" ")).toMatch(/Nothing is assumed allowed/);
  });

  it("treats an HTML body or a 5xx observation as unknown, not as an empty policy", async () => {
    const html = await evaluateScenario(
      input({
        current: {
          text: "<!DOCTYPE html><html>Oops</html>",
          label: "live_observed",
          statusCode: 200,
        },
      }),
    );
    expect(cell(html, "GPTBot", "/").current.result).toBe("unknown");
    const error = await evaluateScenario(
      input({
        current: { text: "User-agent: *\nDisallow:\n", label: "live_observed", statusCode: 503 },
      }),
    );
    expect(cell(error, "GPTBot", "/").current.result).toBe("unknown");
  });

  it("source-labels the documented Content Signals sample while REP for / is unchanged", async () => {
    const sample =
      "User-agent: *\nContent-signal: search=yes, ai-train=no, use=reference\nAllow: /\n";
    const result = await evaluateScenario(
      input({
        current: { text: "User-agent: *\nAllow: /\n", label: "user_supplied" },
        candidate: { text: sample },
      }),
    );
    for (const token of ["GPTBot", "OAI-SearchBot", "*"]) {
      expect(cell(result, token, "/").change).toBe("unchanged");
      expect(cell(result, token, "/").candidate.result).toBe("allowed");
    }
    const signals = result.contentSignals.find((row) => row.crawler.userAgentToken === "GPTBot")!;
    expect(signals.candidate.scope).toBe("wildcard_group");
    expect(signals.candidate.signals).toEqual({ search: "yes", "ai-train": "no" });
    expect(signals.candidate.signals["ai-input"]).toBeUndefined();
    expect(signals.candidate.useExtension?.value).toBe("reference");
    expect(signals.candidate.evidenceLines).toEqual([2]);
  });

  it("labels wildcard Content Signals as ambiguous for a crawler with its own group", async () => {
    const text =
      "User-agent: *\nContent-signal: ai-train=no\nAllow: /\n\nUser-agent: GPTBot\nAllow: /\n";
    const result = await evaluateScenario(input({ candidate: { text } }));
    const gpt = result.contentSignals.find((row) => row.crawler.userAgentToken === "GPTBot")!;
    expect(gpt.candidate.scope).toBe("ambiguous");
    expect(gpt.candidate.signals).toEqual({});
    expect(gpt.candidate.wildcardSignals).toEqual({ "ai-train": "no" });
  });

  it("reports conflicting Content Signals without choosing a value", async () => {
    const text =
      "User-agent: *\nContent-signal: ai-train=yes\nContent-signal: ai-train=no\nAllow: /\n";
    const result = await evaluateScenario(input({ candidate: { text } }));
    const any = result.contentSignals.find((row) => row.crawler.userAgentToken === "*")!;
    expect(any.candidate.signals["ai-train"]).toBe("conflicting");
    expect(result.contentSignalIssues.candidate.some((i) => i.code === "CONFLICTING_VALUES")).toBe(
      true,
    );
  });

  it("includes unlisted tokens from the input and the wildcard fallback", async () => {
    const result = await evaluateScenario(
      input({
        candidate: { text: "User-agent: NewAIBot\nDisallow: /\n\nUser-agent: *\nAllow: /\n" },
      }),
    );
    const tokens = new Set(result.rows.map((row) => row.crawler.userAgentToken));
    expect(tokens.has("NewAIBot")).toBe(true);
    expect(tokens.has("*")).toBe(true);
    expect(result.rows.find((r) => r.crawler.userAgentToken === "NewAIBot")!.crawler.source).toBe(
      "input_token",
    );
  });

  it("flags a Cloudflare managed block", async () => {
    const text =
      "# BEGIN Cloudflare Managed content\n\nUser-Agent: *\nContent-signal: search=yes, ai-train=no\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /\n\n# END Cloudflare Managed Content\nUser-agent: *\nDisallow: /lp\n";
    const result = await evaluateScenario(
      input({ current: { text, label: "live_observed", statusCode: 200 }, candidate: { text } }),
    );
    expect(result.providerManaged.current).toMatchObject({
      provider: "cloudflare",
      startLine: 1,
      endLine: 10,
    });
    expect(result.warnings.join(" ")).toMatch(/Cloudflare managed block/);
    // The merged wildcard groups keep /lp blocked despite the managed Allow: /.
    expect(
      cell(
        await evaluateScenario(
          input({ current: { text, label: "user_supplied" }, candidate: { text }, paths: ["/lp"] }),
        ),
        "OAI-SearchBot",
        "/lp",
      ).candidate.result,
    ).toBe("blocked");
  });

  it("never claims deployment, live verification or ranking outcomes", async () => {
    const result = await evaluateScenario(input());
    const text = JSON.stringify(result).toLowerCase();
    for (const phrase of [
      "deployed",
      "crawler stopped",
      "ranking improved",
      "live verified",
      "verified live",
    ]) {
      expect(text).not.toContain(phrase);
    }
    expect(result.labels.crawlerOutcomes).toBe("simulated");
  });

  it("rejects oversized and HTML candidates", async () => {
    await expect(
      evaluateScenario(input({ candidate: { text: "#".repeat(512_001) } })),
    ).rejects.toThrow(/larger than/);
    await expect(
      evaluateScenario(input({ candidate: { text: "<html><body>x</body></html>" } })),
    ).rejects.toThrow(/HTML/);
    await expect(evaluateScenario(input({ candidate: { text: "   " } }))).rejects.toThrow(/empty/);
  });

  it("stays within a CPU budget for 50 paths × 24+ tokens on a large policy", async () => {
    const rules = Array.from({ length: 2_000 }, (_, i) => `Disallow: /section-${i}/*/page$`);
    const text = `User-agent: *\n${rules.join("\n")}\n`;
    const paths = Array.from({ length: 49 }, (_, i) => `/section-${i * 40}/a/page`);
    const crawlers = Array.from({ length: 30 }, (_, i) => ({
      ...TEST_CRAWLERS[0]!,
      id: `c${i}`,
      userAgentToken: `Bot${i}`,
    }));
    const started = performance.now();
    const result = await evaluateScenario(
      input({
        current: { text, label: "user_supplied" },
        candidate: { text },
        paths,
        maxPaths: 50,
        crawlers,
      }),
    );
    const elapsed = performance.now() - started;
    expect(result.rows.length).toBe(31 * 50);
    expect(elapsed).toBeLessThan(5_000);
  });
});
