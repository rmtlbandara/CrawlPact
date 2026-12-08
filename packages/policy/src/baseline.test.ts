import { describe, expect, it } from "vitest";
import {
  buildBaselineExpectations,
  classifyObservation,
  compareBaseline,
  isNotifiableBaselineOutcome,
} from "./baseline";
import type { BaselineForComparison, BaselineObservation } from "./baseline";
import { RULESET_2026_10_1, RULESET_2026_12_1 } from "./ruleset";
import { TEST_CRAWLERS } from "./test-fixtures";

const INTENT = "User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nAllow: /\n";

function baseline(overrides: Partial<BaselineForComparison> = {}): BaselineForComparison {
  return {
    expectations: buildBaselineExpectations({
      referenceText: INTENT,
      crawlers: TEST_CRAWLERS,
      paths: ["/blog/"],
      maxPaths: 3,
      rulesetVersion: RULESET_2026_12_1,
    }),
    registryVersion: "2026.09.1",
    rulesetVersion: RULESET_2026_12_1,
    referenceRobotsHash: "ref",
    preset: "allow_search_block_training",
    ...overrides,
  };
}

function observed(
  text: string,
  overrides: Partial<Extract<BaselineObservation, { kind: "observed" }>> = {},
): BaselineObservation {
  return {
    kind: "observed",
    robotsText: text,
    statusCode: 200,
    robotsHash: "h1",
    registryCrawlers: TEST_CRAWLERS,
    registryVersion: "2026.09.1",
    rulesetVersion: RULESET_2026_12_1,
    ...overrides,
  };
}

describe("baseline comparison", () => {
  it("matches when the served policy equals the approved intent", () => {
    const { outcome, details } = compareBaseline(baseline(), observed(INTENT), []);
    expect(outcome).toBe("match");
    expect(details.mismatchCount).toBe(0);
  });

  it("reports not-yet-matching before any match, and a regression after one", () => {
    const before = compareBaseline(baseline(), observed("User-agent: *\nAllow: /\n"), []);
    expect(before.outcome).toBe("not_yet_matching");
    const after = compareBaseline(baseline(), observed("User-agent: *\nAllow: /\n"), [
      { outcome: "match", observedRobotsHash: "h0" },
    ]);
    expect(after.outcome).toBe("website_regression");
    expect(after.details.mismatches[0]).toMatchObject({
      token: "GPTBot",
      expected: "blocked",
      observed: "allowed",
    });
    expect(isNotifiableBaselineOutcome(after.outcome)).toBe(true);
  });

  it("a registry-only update never creates a false website regression", () => {
    const extra = [
      ...TEST_CRAWLERS,
      {
        id: "c_new",
        name: "NewBot",
        operatorName: "X",
        userAgentToken: "NewBot",
        purpose: "training" as const,
        lifecycleStatus: "active" as const,
      },
    ];
    const { outcome, details } = compareBaseline(
      baseline(),
      observed(INTENT, { registryCrawlers: extra, registryVersion: "2026.12.1" }),
      [{ outcome: "match", observedRobotsHash: "h1" }],
    );
    expect(outcome).toBe("registry_only_change");
    expect(details.registry.added).toEqual(["NewBot"]);
    expect(details.mismatchCount).toBe(0);
    expect(isNotifiableBaselineOutcome(outcome)).toBe(false);
  });

  it("attributes only what is proven when the website and registry both change", () => {
    const extra = TEST_CRAWLERS.map((c) =>
      c.userAgentToken === "CCBot" ? { ...c, purpose: "research" as const } : c,
    );
    const { outcome, details } = compareBaseline(
      baseline(),
      observed("User-agent: *\nAllow: /\n", {
        registryCrawlers: extra,
        registryVersion: "2026.12.1",
      }),
      [{ outcome: "match", observedRobotsHash: "h0" }],
    );
    expect(outcome).toBe("mixed_change");
    expect(details.causes).toEqual(["website", "registry"]);
    expect(details.registry.purposeChanged).toEqual([
      { token: "CCBot", from: "training", to: "research" },
    ]);
  });

  it("separates a ruleset-only change from a website change", () => {
    const old = baseline({
      expectations: buildBaselineExpectations({
        referenceText: "User-agent: *\nDisallow:\n",
        crawlers: TEST_CRAWLERS,
        paths: [],
        maxPaths: 3,
        rulesetVersion: RULESET_2026_10_1,
      }),
      rulesetVersion: RULESET_2026_10_1,
    });
    const { outcome, details } = compareBaseline(
      old,
      observed("User-agent: *\nDisallow:\n", { rulesetVersion: RULESET_2026_12_1 }),
      [{ outcome: "match", observedRobotsHash: "h1" }],
    );
    expect(outcome).toBe("ruleset_only_change");
    expect(details.ruleset.cellsChangedBySemantics).toBeGreaterThan(0);
    expect(details.mismatchCount).toBe(0);
  });

  it("an unreachable domain never verifies successfully", () => {
    const { outcome } = compareBaseline(
      baseline(),
      {
        kind: "inconclusive",
        reason: "timeout",
        registryVersion: "2026.09.1",
        rulesetVersion: RULESET_2026_12_1,
      },
      [{ outcome: "match", observedRobotsHash: "h1" }],
    );
    expect(outcome).toBe("inconclusive");
  });

  it("classifies observations by status: 4xx = no policy, 5xx/429/HTML/truncated = inconclusive", () => {
    expect(classifyObservation({ ok: true, statusCode: 404, body: "<html>nf</html>" })).toEqual({
      usable: true,
      text: "",
    });
    expect(classifyObservation({ ok: true, statusCode: 429, body: "" }).usable).toBe(false);
    expect(classifyObservation({ ok: true, statusCode: 503, body: "" }).usable).toBe(false);
    expect(classifyObservation({ ok: false, statusCode: null, body: null }).usable).toBe(false);
    expect(classifyObservation({ ok: true, statusCode: 200, body: "<!DOCTYPE html>" }).usable).toBe(
      false,
    );
    expect(
      classifyObservation({ ok: true, statusCode: 200, body: "User-agent: *", truncated: true })
        .usable,
    ).toBe(false);
    expect(
      classifyObservation({ ok: true, statusCode: 200, body: "User-agent: *\nAllow: /" }),
    ).toEqual({ usable: true, text: "User-agent: *\nAllow: /" });
  });

  it("is inconclusive when stored expectations were pruned", () => {
    const pruned = baseline();
    pruned.expectations = { ...pruned.expectations, expected: "" };
    expect(compareBaseline(pruned, observed(INTENT), []).outcome).toBe("inconclusive");
  });

  it("Free's 3-path baseline stores the root plus two selected paths", () => {
    const expectations = buildBaselineExpectations({
      referenceText: INTENT,
      crawlers: TEST_CRAWLERS,
      paths: ["/a", "/b"],
      maxPaths: 3,
      rulesetVersion: RULESET_2026_12_1,
    });
    expect(expectations.paths).toEqual(["/", "/a", "/b"]);
    expect(expectations.expected.length).toBe(expectations.tokens.length * 3);
  });
});
