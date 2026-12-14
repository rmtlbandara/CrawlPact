import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { RULESET_2026_12_1, buildBaselineExpectations, compareBaseline } from "@crawlpact/policy";
import type { BaselineForComparison, BaselineObservation } from "@crawlpact/policy";
import { TEST_CRAWLERS } from "../../../../../packages/policy/src/test-fixtures";
import fixture, { ROBOTS_VARIANTS, resolveRobotsVariant } from "../../../../e2e-fixture/src/worker";

// The e2e fixture (apps/e2e-fixture) is the CrawlPact-owned scan target used
// for the production website-regression acceptance test. These tests pin its
// robots.txt variants to what the real classifier makes of them.

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

function observed(text: string): BaselineObservation {
  return {
    kind: "observed",
    robotsText: text,
    statusCode: 200,
    robotsHash: sha256(text),
    registryCrawlers: TEST_CRAWLERS,
    registryVersion: "2026.09.1",
    rulesetVersion: RULESET_2026_12_1,
  };
}

const baseline: BaselineForComparison = {
  expectations: buildBaselineExpectations({
    referenceText: ROBOTS_VARIANTS.standard,
    crawlers: TEST_CRAWLERS,
    paths: ["/"],
    maxPaths: 3,
    rulesetVersion: RULESET_2026_12_1,
  }),
  registryVersion: "2026.09.1",
  rulesetVersion: RULESET_2026_12_1,
  referenceRobotsHash: sha256(ROBOTS_VARIANTS.standard),
  preset: "allow_search_block_training",
};

describe("e2e fixture robots.txt variants", () => {
  it("keeps the standard variant byte-identical to the long-standing fixture content", () => {
    expect(sha256(ROBOTS_VARIANTS.standard).slice(0, 16)).toBe("db6ba1e0ee2148f4");
  });

  it("fails safe to standard for a missing or unknown variant", () => {
    expect(resolveRobotsVariant(undefined)).toBe("standard");
    expect(resolveRobotsVariant("constructor")).toBe("standard");
    expect(resolveRobotsVariant("baseline-regression")).toBe("baseline-regression");
  });

  it("serves the deploy-time variant with a variant header", async () => {
    const response = await fixture.fetch(
      new Request("https://e2e-fixture.crawlpact.com/robots.txt"),
      { ROBOTS_VARIANT: "baseline-regression" },
    );
    expect(response.headers.get("X-Fixture-Robots-Variant")).toBe("baseline-regression");
    expect(await response.text()).toBe(ROBOTS_VARIANTS["baseline-regression"]);
  });

  it("classifies the regression variant as a website regression of a standard baseline", () => {
    const matched = compareBaseline(baseline, observed(ROBOTS_VARIANTS.standard), []);
    expect(matched.outcome).toBe("match");

    const regressed = compareBaseline(baseline, observed(ROBOTS_VARIANTS["baseline-regression"]), [
      { outcome: "match", observedRobotsHash: sha256(ROBOTS_VARIANTS.standard) },
    ]);
    expect(regressed.outcome).toBe("website_regression");
    expect(regressed.details.causes).toEqual(["website"]);
    expect(regressed.details.mismatches.every((m) => m.token === "GPTBot")).toBe(true);
    expect(regressed.details.mismatches[0]).toMatchObject({
      expected: "blocked",
      observed: "allowed",
    });
  });
});
