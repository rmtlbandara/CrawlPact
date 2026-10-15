import { describe, expect, it } from "vitest";
import path from "node:path";
import { findUnsupportedClaims, lintPublicClaims } from "./claim-lint.mjs";

describe("findUnsupportedClaims", () => {
  it("flags the CP-05 claim that implied CrawlPact observes traffic", () => {
    const findings = findUnsupportedClaims(
      "blocking all three together is the most common\nmisconfiguration CrawlPact sees in this operator's traffic.",
    );
    expect(findings.map((f) => f.line)).toEqual([1, 2, 2]);
  });

  it("allows ordinary wording", () => {
    expect(findUnsupportedClaims("This is a common pattern in robots.txt examples.")).toEqual([]);
  });

  it("allows an evidenced claim marked on the same or previous line", () => {
    expect(
      findUnsupportedClaims(
        "<!-- claim-evidence: dataset X, n=1,000, Sept 2026 -->\nThe most common issue is Y.",
      ),
    ).toEqual([]);
  });

  it("finds no unsupported claims in the public site", () => {
    expect(lintPublicClaims(path.resolve(import.meta.dirname, "../.."))).toEqual([]);
  });
});
