import { describe, expect, it } from "vitest";
import { buildCrawlerMatrixRow, type CrawlerMatrixSourceRow } from "./get-scan-report";

function fakeRow(overrides: Partial<CrawlerMatrixSourceRow> = {}): CrawlerMatrixSourceRow {
  return {
    crawlerId: "crw_test",
    result: "allowed",
    matchedRule: "Allow: /",
    matchedLineNumber: 4,
    crawlerName: "GPTBot",
    operatorName: "OpenAI",
    purpose: "training",
    lastVerifiedAt: "2026-07-20T00:00:00.000Z",
    ...overrides,
  };
}

describe("buildCrawlerMatrixRow", () => {
  it("attaches the governed robots.txt-compliance caveat for a crawler with a documented exception", () => {
    const row = buildCrawlerMatrixRow(fakeRow({ crawlerName: "ChatGPT-User" }));
    expect(row.robotsComplianceCaveat).toMatch(/robots\.txt rules may not apply/);
  });

  it("leaves the caveat null for a crawler with no documented exception", () => {
    const row = buildCrawlerMatrixRow(fakeRow({ crawlerName: "GPTBot" }));
    expect(row.robotsComplianceCaveat).toBeNull();
  });

  it("passes through every other field unchanged", () => {
    const source = fakeRow();
    const row = buildCrawlerMatrixRow(source);
    expect(row).toMatchObject({
      crawlerId: source.crawlerId,
      crawlerName: source.crawlerName,
      operator: source.operatorName,
      purpose: source.purpose,
      result: source.result,
      matchedRule: source.matchedRule,
      matchedLineNumber: source.matchedLineNumber,
      source: "robots.txt",
      lastVerified: source.lastVerifiedAt,
    });
  });
});
