import { describe, expect, it } from "vitest";
import { getRobotsComplianceCaveat, ROBOTS_COMPLIANCE_CAVEATS } from "./robots-compliance-caveats";

describe("getRobotsComplianceCaveat", () => {
  it.each(Object.keys(ROBOTS_COMPLIANCE_CAVEATS))(
    "returns the governed caveat text for %s",
    (token) => {
      expect(getRobotsComplianceCaveat(token)).toBe(ROBOTS_COMPLIANCE_CAVEATS[token]);
    },
  );

  it("returns null for a crawler with no documented robots.txt exception", () => {
    expect(getRobotsComplianceCaveat("GPTBot")).toBeNull();
    expect(getRobotsComplianceCaveat("Googlebot")).toBeNull();
  });

  it("returns null for an unknown token rather than throwing", () => {
    expect(getRobotsComplianceCaveat("Not-A-Real-Crawler")).toBeNull();
  });

  it("every entry names its vendor's own documentation, not a CrawlPact inference", () => {
    for (const text of Object.values(ROBOTS_COMPLIANCE_CAVEATS)) {
      expect(text).toMatch(/own documentation states/);
    }
  });
});
