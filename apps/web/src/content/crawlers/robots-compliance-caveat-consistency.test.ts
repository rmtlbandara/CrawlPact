import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ROBOTS_COMPLIANCE_CAVEATS } from "@crawlpact/registry";

/**
 * Guards against the audit-result caveat (packages/registry's
 * ROBOTS_COMPLIANCE_CAVEATS, rendered in AuditReportView.tsx) silently
 * drifting from the public crawler pages' own "A `robots.txt` limitation
 * worth knowing" sections — the two are independently maintained files, so
 * nothing else would catch one being updated without the other.
 */
describe("ROBOTS_COMPLIANCE_CAVEATS stays in sync with crawler pages", () => {
  const dir = fileURLToPath(new URL(".", import.meta.url));
  const files = readdirSync(dir).filter((f) => f.endsWith(".md"));
  const HEADING = /^## A `robots\.txt` limitation worth knowing/m;

  const pagesWithCaveatHeading = new Map<string, string>();
  for (const file of files) {
    const content = readFileSync(`${dir}${file}`, "utf-8");
    const tokenMatch = content.match(/^userAgentToken:\s*"([^"]+)"/m);
    if (!tokenMatch) continue;
    if (HEADING.test(content)) {
      pagesWithCaveatHeading.set(tokenMatch[1] ?? "", file);
    }
  }

  it("found at least one crawler page with the limitation heading (sanity check)", () => {
    expect(pagesWithCaveatHeading.size).toBeGreaterThan(0);
  });

  it.each([...pagesWithCaveatHeading.entries()])(
    "%s's page carries the limitation heading and has a governed caveat entry",
    (token) => {
      expect(ROBOTS_COMPLIANCE_CAVEATS[token]).toBeDefined();
    },
  );

  it.each(Object.keys(ROBOTS_COMPLIANCE_CAVEATS))(
    "governed caveat entry for %s has a matching crawler page with the limitation heading",
    (token) => {
      expect(pagesWithCaveatHeading.has(token)).toBe(true);
    },
  );
});
