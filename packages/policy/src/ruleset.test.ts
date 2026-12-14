import { describe, expect, it } from "vitest";
import {
  RULESET_2026_07_2,
  RULESET_2026_10_1,
  RULESET_2026_12_1,
  RULESET_2026_12_2,
  robotsSemanticsFor,
  rulesetCapabilities,
} from "./ruleset";

/**
 * Replay guard: scans are persisted under the ruleset active at scan time and
 * re-read under that ruleset, so the capabilities of every published ruleset
 * are frozen. These literal expectations must never be edited for an existing
 * ruleset — a behaviour change ships as a new ruleset id.
 */
describe("rulesetCapabilities", () => {
  it("2026.07.2 (and pre-ruleset scans) keep the original behaviour", () => {
    const legacy = {
      robotsSemantics: "legacy_2026_07",
      robotsContentSignals: false,
      rsl10: false,
      neutralOptionalSignals: false,
      robotsHttpStatusSemantics: false,
      sitemapAbsenceNeutral: false,
    };
    expect(rulesetCapabilities(RULESET_2026_07_2)).toEqual(legacy);
    expect(rulesetCapabilities(null)).toEqual(legacy);
  });

  it("2026.10.1 is unchanged", () => {
    expect(rulesetCapabilities(RULESET_2026_10_1)).toEqual({
      robotsSemantics: "legacy_2026_07",
      robotsContentSignals: true,
      rsl10: true,
      neutralOptionalSignals: true,
      robotsHttpStatusSemantics: false,
      sitemapAbsenceNeutral: false,
    });
  });

  it("2026.12.1 is unchanged", () => {
    expect(rulesetCapabilities(RULESET_2026_12_1)).toEqual({
      robotsSemantics: "rfc9309_2026_12",
      robotsContentSignals: true,
      rsl10: true,
      neutralOptionalSignals: true,
      robotsHttpStatusSemantics: false,
      sitemapAbsenceNeutral: false,
    });
  });

  it("2026.12.2 adds RFC 9309 status handling, sitemap neutrality and the 12b semantics", () => {
    expect(RULESET_2026_12_2).toBe("rules_2026_12_2");
    expect(rulesetCapabilities(RULESET_2026_12_2)).toEqual({
      robotsSemantics: "rfc9309_2026_12b",
      robotsContentSignals: true,
      rsl10: true,
      neutralOptionalSignals: true,
      robotsHttpStatusSemantics: true,
      sitemapAbsenceNeutral: true,
    });
  });

  it("any later (unknown) ruleset id gets the current behaviour", () => {
    expect(rulesetCapabilities("rules_2027_01_1")).toEqual(rulesetCapabilities(RULESET_2026_12_2));
  });

  it("robotsSemanticsFor follows the capabilities", () => {
    expect(robotsSemanticsFor(RULESET_2026_07_2)).toBe("legacy_2026_07");
    expect(robotsSemanticsFor(RULESET_2026_10_1)).toBe("legacy_2026_07");
    expect(robotsSemanticsFor(RULESET_2026_12_1)).toBe("rfc9309_2026_12");
    expect(robotsSemanticsFor(RULESET_2026_12_2)).toBe("rfc9309_2026_12b");
  });
});
