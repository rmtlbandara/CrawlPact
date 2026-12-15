import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  CAVEATS_PENDING_REGISTRY_ACTIVATION,
  ROBOTS_COMPLIANCE_CAVEATS,
} from "@crawlpact/registry";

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

  const pageTokens = new Set(
    files
      .map(
        (file) =>
          readFileSync(`${dir}${file}`, "utf-8").match(/^userAgentToken:\s*"([^"]+)"/m)?.[1],
      )
      .filter((token): token is string => Boolean(token)),
  );
  const published = Object.keys(ROBOTS_COMPLIANCE_CAVEATS).filter(
    (token) => !CAVEATS_PENDING_REGISTRY_ACTIVATION.includes(token),
  );

  it.each(published)(
    "governed caveat entry for %s has a matching crawler page with the limitation heading",
    (token) => {
      expect(pagesWithCaveatHeading.has(token)).toBe(true);
    },
  );

  // A caveat may ship ahead of its registry release, but its public page may not: pages are
  // prerendered and cannot follow the live registry. The page lands after publication, together
  // with removing the token from CAVEATS_PENDING_REGISTRY_ACTIVATION.
  it.each([...CAVEATS_PENDING_REGISTRY_ACTIVATION])(
    "pending caveat %s has a governed entry and no public page yet",
    (token) => {
      expect(ROBOTS_COMPLIANCE_CAVEATS[token]).toBeDefined();
      expect(pageTokens.has(token)).toBe(false);
    },
  );
});
