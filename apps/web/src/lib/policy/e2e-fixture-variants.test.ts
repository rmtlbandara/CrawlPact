import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  RULESET_2026_12_1,
  RULESET_2026_12_2,
  buildBaselineExpectations,
  compareBaseline,
} from "@crawlpact/policy";
import type {
  BaselineExpectations,
  BaselineForComparison,
  BaselineObservation,
  RegistryCrawlerInput,
} from "@crawlpact/policy";
import { TEST_CRAWLERS } from "../../../../../packages/policy/src/test-fixtures";
import fixture, { ROBOTS_VARIANTS, resolveRobotsVariant } from "../../../../e2e-fixture/src/worker";

// The e2e fixture (apps/e2e-fixture) is the CrawlPact-owned scan target used
// for the production website-regression acceptance test. These tests pin its
// robots.txt variants to what the real classifier makes of them.

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

// The production registry governs Googlebot and Applebot; the shared test
// crawler set does not, and the ruleset-fallback variants are about them.
const CRAWLERS: RegistryCrawlerInput[] = [
  ...TEST_CRAWLERS,
  {
    id: "c_googlebot",
    name: "Googlebot",
    operatorName: "Google",
    userAgentToken: "Googlebot",
    purpose: "search",
    lifecycleStatus: "active",
  },
  {
    id: "c_applebot",
    name: "Applebot",
    operatorName: "Apple",
    userAgentToken: "Applebot",
    purpose: "mixed",
    lifecycleStatus: "active",
  },
];

function observed(text: string): BaselineObservation {
  return {
    kind: "observed",
    robotsText: text,
    statusCode: 200,
    robotsHash: sha256(text),
    registryCrawlers: CRAWLERS,
    registryVersion: "2026.09.1",
    rulesetVersion: RULESET_2026_12_1,
  };
}

function baselineFor(referenceText: string): BaselineForComparison {
  return {
    expectations: buildBaselineExpectations({
      referenceText,
      crawlers: CRAWLERS,
      paths: ["/"],
      maxPaths: 3,
      rulesetVersion: RULESET_2026_12_1,
    }),
    registryVersion: "2026.09.1",
    rulesetVersion: RULESET_2026_12_1,
    referenceRobotsHash: sha256(referenceText),
    preset: "allow_search_block_training",
  };
}

const baseline = baselineFor(ROBOTS_VARIANTS.standard);

describe("e2e fixture robots.txt variants", () => {
  it("keeps the standard variant byte-identical to the long-standing fixture content", () => {
    expect(sha256(ROBOTS_VARIANTS.standard).slice(0, 16)).toBe("db6ba1e0ee2148f4");
  });

  it("fails safe to standard for a missing or unknown variant", () => {
    expect(resolveRobotsVariant(undefined)).toBe("standard");
    expect(resolveRobotsVariant("constructor")).toBe("standard");
    expect(resolveRobotsVariant("baseline-regression")).toBe("baseline-regression");
    expect(resolveRobotsVariant("ruleset-fallback")).toBe("ruleset-fallback");
    expect(resolveRobotsVariant("ruleset-fallback-regression")).toBe("ruleset-fallback-regression");
  });

  it("keeps the reconciler schedule's hashes and allowlist identical to the served variants", () => {
    const schedule = JSON.parse(
      readFileSync(
        fileURLToPath(new URL("../../../../e2e-fixture/robots-schedule.json", import.meta.url)),
        "utf8",
      ),
    ) as { variantSha256: Record<string, string> };
    expect(schedule.variantSha256).toEqual(
      Object.fromEntries(Object.entries(ROBOTS_VARIANTS).map(([k, v]) => [k, sha256(v)])),
    );
    const workflow = readFileSync(
      fileURLToPath(
        new URL("../../../../../.github/workflows/reconcile-e2e-fixture.yml", import.meta.url),
      ),
      "utf8",
    );
    const allowlist = /case "\$VARIANT" in\n\s+([^)]+)\)/.exec(workflow)?.[1]?.split("|");
    expect(allowlist).toEqual(Object.keys(ROBOTS_VARIANTS));
  });

  it("keeps the deploy workflow's variant choices identical to the served variants", () => {
    const workflow = readFileSync(
      fileURLToPath(
        new URL("../../../../../.github/workflows/deploy-e2e-fixture.yml", import.meta.url),
      ),
      "utf8",
    );
    const options = /options:\n((?:\s+- .+\n)+)/.exec(workflow)?.[1] ?? "";
    const choices = [...options.matchAll(/- (.+)/g)].map((m) => m[1]?.trim());
    // "none" deploys the schedule alone; standard is never an override (it is the default).
    expect(choices).toEqual([
      "none",
      ...Object.keys(ROBOTS_VARIANTS).filter((variant) => variant !== "standard"),
    ]);
  });

  it("serves a bounded override's variant with a variant header", async () => {
    const now = Date.now();
    const response = await fixture.fetch(
      new Request("https://e2e-fixture.crawlpact.com/robots.txt"),
      {
        ROBOTS_OVERRIDE_VARIANT: "baseline-regression",
        ROBOTS_OVERRIDE_FROM: new Date(now - 60_000).toISOString(),
        ROBOTS_OVERRIDE_UNTIL: new Date(now + 60_000).toISOString(),
      },
    );
    // Outside any schedule window the override applies (inside one, the schedule wins).
    if (response.headers.get("X-Fixture-Robots-Source") === "schedule") return;
    expect(response.headers.get("X-Fixture-Robots-Variant")).toBe("baseline-regression");
    expect(response.headers.get("X-Fixture-Robots-Source")).toBe("override");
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

  // Under 2026.12.1 Applebot has no group of its own in either ruleset-fallback
  // variant and falls back to `User-agent: *` (allowed). These tests pin the
  // 12.1 reading the production baseline is approved under; the ruleset that
  // models Apple's documented Googlebot fallback is tested with that ruleset.
  it("reads the ruleset-fallback variant under 2026.12.1 without the Apple fallback", () => {
    const fallback = baselineFor(ROBOTS_VARIANTS["ruleset-fallback"]);
    // One path ("/"), so expected[i] is token i's cell: "A" allowed, "B" blocked.
    const { tokens, expected } = fallback.expectations;
    const cell = (token: string) => expected[tokens.findIndex((t) => t.token === token)];
    expect(cell("Googlebot")).toBe("B");
    expect(cell("Applebot")).toBe("A");
    expect(cell("GPTBot")).toBe("B");

    expect(
      compareBaseline(fallback, observed(ROBOTS_VARIANTS["ruleset-fallback"]), []).outcome,
    ).toBe("match");
  });

  it("classifies ruleset-fallback-regression as a website regression under one ruleset", () => {
    const fallback = baselineFor(ROBOTS_VARIANTS["ruleset-fallback"]);
    const regressed = compareBaseline(
      fallback,
      observed(ROBOTS_VARIANTS["ruleset-fallback-regression"]),
      [{ outcome: "match", observedRobotsHash: sha256(ROBOTS_VARIANTS["ruleset-fallback"]) }],
    );
    expect(regressed.outcome).toBe("website_regression");
    expect(regressed.details.causes).toEqual(["website"]);
    expect(regressed.details.mismatches.map((m) => m.token)).toEqual(["GPTBot"]);
  });
});

// The two production baselines behind the scheduled acceptance tests (the
// owner's weekly-monitored domain for the notification/de-duplication sweeps
// and recovery, and the Free QA domain for the January recovery) were approved
// under 2026.12.1 against `standard`, before 2026.12.2 went live. Both store
// exactly these expectations (25 tokens, path "/", CCBot and GPTBot blocked).
// These tests replay them under 2026.12.2 so the scheduled plan's expected
// outcomes are pinned by the real classifier, not by a version-id comparison.
const PRODUCTION_TOKENS: [string, string][] = [
  ["Amazonbot", "mixed"],
  ["Amzn-SearchBot", "search"],
  ["Amzn-User", "user_triggered"],
  ["Applebot", "mixed"],
  ["Applebot-Extended", "training"],
  ["bingbot", "search"],
  ["CCBot", "research"],
  ["ChatGPT-User", "user_triggered"],
  ["Claude-SearchBot", "search"],
  ["Claude-User", "user_triggered"],
  ["ClaudeBot", "training"],
  ["Google-CloudVertexBot", "agent"],
  ["Google-Extended", "training"],
  ["Googlebot", "search"],
  ["GoogleOther", "unknown"],
  ["GPTBot", "training"],
  ["Meta-ExternalAds", "advertising_validation"],
  ["Meta-ExternalAgent", "training"],
  ["Meta-ExternalFetcher", "agent"],
  ["Meta-WebIndexer", "search"],
  ["OAI-AdsBot", "advertising_validation"],
  ["OAI-SearchBot", "search"],
  ["Perplexity-User", "user_triggered"],
  ["PerplexityBot", "search"],
];
const crawlerId = (token: string) => `crw_${token.toLowerCase().replace(/-/g, "_")}`;
const PRODUCTION_EXPECTATIONS = {
  schemaVersion: 1,
  tokens: [
    ...PRODUCTION_TOKENS.map(([token, purpose]) => ({
      token,
      crawlerId: crawlerId(token),
      purpose,
      source: "registry",
    })),
    { token: "*", crawlerId: null, purpose: "unknown", source: "wildcard_fallback" },
  ],
  paths: ["/"],
  expected: "AAAAAABAAAAAAAABAAAAAAAAA",
} as unknown as BaselineExpectations;
const PRODUCTION_REGISTRY = "8d192f1d-3c44-4f83-9cea-32e56fc54092";
const PRODUCTION_CRAWLERS = PRODUCTION_TOKENS.map(([token, purpose]) => ({
  id: crawlerId(token),
  name: token,
  operatorName: "registry",
  userAgentToken: token,
  purpose,
  lifecycleStatus: "active",
})) as RegistryCrawlerInput[];

const scheduledBaseline: BaselineForComparison = {
  expectations: PRODUCTION_EXPECTATIONS,
  registryVersion: PRODUCTION_REGISTRY,
  rulesetVersion: RULESET_2026_12_1,
  referenceRobotsHash: sha256(ROBOTS_VARIANTS.standard),
  preset: "maximum_ai_visibility",
};
const observedUnder = (text: string, rulesetVersion: string): BaselineObservation => ({
  kind: "observed",
  robotsText: text,
  statusCode: 200,
  robotsHash: sha256(text),
  registryCrawlers: PRODUCTION_CRAWLERS,
  registryVersion: PRODUCTION_REGISTRY,
  rulesetVersion,
});
const STANDARD = ROBOTS_VARIANTS.standard;
const REGRESSION = ROBOTS_VARIANTS["baseline-regression"];
const manualMatch = { outcome: "match" as const, observedRobotsHash: sha256(STANDARD) };
const regressed = {
  outcome: "website_regression" as const,
  observedRobotsHash: sha256(REGRESSION),
};

describe("scheduled acceptance baselines (approved under 2026.12.1) replayed under 2026.12.2", () => {
  it("reconstructs the stored expectations from the fixture under 2026.12.1", () => {
    const rebuilt = buildBaselineExpectations({
      referenceText: STANDARD,
      crawlers: PRODUCTION_CRAWLERS,
      paths: ["/"],
      maxPaths: 3,
      rulesetVersion: RULESET_2026_12_1,
    });
    expect(rebuilt.expected).toBe(PRODUCTION_EXPECTATIONS.expected);
    expect(rebuilt.tokens.map((t) => t.token)).toEqual(
      PRODUCTION_EXPECTATIONS.tokens.map((t) => t.token),
    );
  });

  it.each([
    ["standard", STANDARD],
    ["baseline-regression", REGRESSION],
  ])("reads %s identically under both rulesets on every stored cell", (_name, text) => {
    for (const prior of [[], [manualMatch]]) {
      const result = compareBaseline(
        scheduledBaseline,
        observedUnder(text, RULESET_2026_12_2),
        prior,
      );
      expect(result.details.ruleset.cellsChangedBySemantics).toBe(0);
      expect(result.details.causes).not.toContain("ruleset");
    }
  });

  it("sweep 1: the regression is a website regression, not a mixed change", () => {
    const sweep1 = compareBaseline(
      scheduledBaseline,
      observedUnder(REGRESSION, RULESET_2026_12_2),
      [manualMatch],
    );
    expect(sweep1.outcome).toBe("website_regression");
    expect(sweep1.details.causes).toEqual(["website"]);
    expect(sweep1.details.mismatches.map((m) => m.token)).toEqual(["GPTBot"]);
  });

  it("sweep 2: the same file is the same outcome and hash, so the notification de-dupes", () => {
    const sweep2 = compareBaseline(
      scheduledBaseline,
      observedUnder(REGRESSION, RULESET_2026_12_2),
      [regressed, manualMatch],
    );
    expect(sweep2.outcome).toBe("website_regression");
    expect(sweep2.details.observedHashChangedSincePrevious).toBe(false);
  });

  it("recovery: restoring standard is a match, not a ruleset-only change", () => {
    for (const prior of [
      [regressed, regressed, manualMatch],
      [regressed, manualMatch],
    ]) {
      const recovery = compareBaseline(
        scheduledBaseline,
        observedUnder(STANDARD, RULESET_2026_12_2),
        prior,
      );
      expect(recovery.outcome).toBe("match");
      expect(recovery.details.ruleset).toMatchObject({
        baselineVersion: RULESET_2026_12_1,
        observedVersion: RULESET_2026_12_2,
        cellsChangedBySemantics: 0,
      });
    }
  });
});
