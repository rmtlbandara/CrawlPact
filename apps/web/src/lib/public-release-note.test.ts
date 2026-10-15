import { describe, expect, it } from "vitest";
import { publicReleaseNote } from "./public-release-note";

describe("publicReleaseNote", () => {
  it("removes the internal path from the 2026.07.3 note and keeps the historical figures", () => {
    expect(
      publicReleaseNote(
        "Full registry: 21 crawlers across 9 operators, each source-verified against the operator's own published documentation (see docs/registry/SOURCE_VERIFICATION_POLICY.md).",
      ),
    ).toBe(
      "Full registry: 21 crawlers across 9 operators, each source-verified against the operator's own published documentation.",
    );
  });

  it("leaves notes without repository references unchanged", () => {
    const note =
      "Add Applebot to the governed crawler registry following source verification against Apple’s official documentation.";
    expect(publicReleaseNote(note)).toBe(note);
  });

  it("removes a parenthetical repository reference without 'see'", () => {
    expect(publicReleaseNote("Checked against official sources (docs/registry/SOURCES.md).")).toBe(
      "Checked against official sources.",
    );
  });
});
