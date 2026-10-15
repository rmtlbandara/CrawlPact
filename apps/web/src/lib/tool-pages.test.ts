import { describe, expect, it } from "vitest";
import { evaluateRobots, parseRobotsTxt } from "@crawlpact/robots";
import { evaluateRobotsContentSignals, parseLlmsTxt, validateRsl } from "@crawlpact/scanner";
import { TOOL_PAGES } from "./tool-pages";
import { BRAND_TITLE_SUFFIX, TITLE_MAX_LENGTH } from "./seo-title";

// Capability proof (EX-03): every worked example a tool page publishes is run through the same
// parser the tool uses, so a page can never show a result the product would not produce.

describe("tool page metadata", () => {
  it.each(Object.values(TOOL_PAGES))("$slug has a valid title and description", (page) => {
    expect(page.documentTitle.endsWith(BRAND_TITLE_SUFFIX)).toBe(true);
    expect(page.documentTitle.length).toBeLessThanOrEqual(TITLE_MAX_LENGTH);
    expect(page.description.length).toBeGreaterThanOrEqual(25);
    expect(page.description.length).toBeLessThanOrEqual(160);
    expect(page.faqs.length).toBeGreaterThanOrEqual(2);
  });

  it("covers exactly the five published tools", () => {
    expect(Object.keys(TOOL_PAGES).sort()).toEqual([
      "ai-crawler-checker",
      "content-signals-checker",
      "llms-txt-validator",
      "robots-txt-ai-validator",
      "rsl-validator",
    ]);
  });
});

describe("tool page worked examples match real parser output", () => {
  it("AI crawler checker", () => {
    const robots = parseRobotsTxt(TOOL_PAGES["ai-crawler-checker"]!.example.input);
    expect(evaluateRobots(robots, "GPTBot", "/")).toMatchObject({
      result: "blocked",
      lineNumber: 2,
    });
    expect(evaluateRobots(robots, "OAI-SearchBot", "/")).toMatchObject({
      result: "allowed",
      lineNumber: 5,
    });
    expect(evaluateRobots(robots, "ChatGPT-User", "/")).toMatchObject({
      result: "allowed",
      lineNumber: 5,
    });
    expect(evaluateRobots(robots, "ClaudeBot", "/")).toMatchObject({ result: "allowed" });
  });

  it("robots.txt validator", () => {
    const robots = parseRobotsTxt(TOOL_PAGES["robots-txt-ai-validator"]!.example.input);
    const byLine = (line: number) => robots.issues.find((issue) => issue.lineNumber === line);
    expect(byLine(1)).toMatchObject({ code: "RULE_BEFORE_GROUP", severity: "warning" });
    expect(byLine(4)).toMatchObject({ code: "INVALID_SITEMAP", severity: "warning" });
    expect(byLine(5)).toMatchObject({ code: "NON_STANDARD_FIELD", severity: "info" });
    expect(robots.groups).toEqual([
      expect.objectContaining({ userAgents: ["*"], startLine: 2, endLine: 3 }),
    ]);
  });

  it("Content Signals checker", () => {
    const result = evaluateRobotsContentSignals(
      parseRobotsTxt(TOOL_PAGES["content-signals-checker"]!.example.input),
    );
    expect(result.wildcard?.signals).toEqual({ search: "yes", "ai-train": "no" });
    expect(result.wildcard?.useExtension?.value).toBe("reference");
  });

  it("RSL validator", () => {
    const result = validateRsl(TOOL_PAGES["rsl-validator"]!.example.input);
    expect(result.conformant).toBe(true);
    expect(result.contents[0]!.licenses[0]!.usage).toEqual({
      search: "unspecified",
      "ai-index": "unspecified",
      "ai-input": "prohibited",
      "ai-train": "prohibited",
    });
    expect(result.contents[0]!.licenses[0]!.payment[0]!.type).toBe("free");
  });

  it("llms.txt validator", () => {
    const result = parseLlmsTxt(TOOL_PAGES["llms-txt-validator"]!.example.input);
    expect(result.hasH1Heading).toBe(true);
    expect(result.linkedResources).toHaveLength(2);
  });
});
