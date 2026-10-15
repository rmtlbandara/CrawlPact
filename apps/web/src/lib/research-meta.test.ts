import { describe, expect, it } from "vitest";
import { researchMetaDescription } from "./research-meta";

describe("researchMetaDescription", () => {
  it("keeps a summary that fits", () => {
    expect(researchMetaDescription("Short summary.", "Title")).toBe("Short summary.");
  });

  it("composes a description for the live 216-character summary instead of slicing it", () => {
    const summary =
      "A source-backed snapshot of CrawlPact's verified AI-crawler registry as of release 2026.09.1: 24 tracked crawler records across 9 operators, classified by purpose, lifecycle status, and source-verification freshness.";
    const result = researchMetaDescription(
      summary,
      "AI Crawler Registry Landscape — September 2026",
    );
    expect(result).toBe(
      "CrawlPact research: AI Crawler Registry Landscape — September 2026, with its dataset, methodology, exact denominators and limitations.",
    );
    expect(result.length).toBeLessThanOrEqual(160);
  });

  it("falls back to a generic description for a very long title", () => {
    expect(researchMetaDescription("x".repeat(200), "y".repeat(120)).length).toBeLessThanOrEqual(
      160,
    );
  });
});
